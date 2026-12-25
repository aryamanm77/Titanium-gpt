import { bytes, check, type Registry, type Transform } from '../types'

const audio = ['mp3', 'wav', 'ogg', 'm4a', 'flac']
const video = ['mp4', 'webm', 'gif']
const codecs: Record<string, string[]> = {
  mp3: ['-c:a', 'libmp3lame'],
  wav: ['-c:a', 'pcm_s16le'],
  ogg: ['-c:a', 'libvorbis'],
  m4a: ['-c:a', 'aac'],
  flac: ['-c:a', 'flac'],
  mp4: [
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    'pad=ceil(iw/2)*2:ceil(ih/2)*2',
    '-c:a',
    'aac',
  ],
  webm: [
    '-c:v',
    'libvpx',
    '-vf',
    'pad=max(16\\,ceil(iw/2)*2):max(16\\,ceil(ih/2)*2)',
    '-pix_fmt',
    'yuv420p',
    '-deadline',
    'realtime',
    '-cpu-used',
    '8',
    '-c:a',
    'libopus',
  ],
  gif: ['-an', '-vf', 'fps=12'],
  png: ['-frames:v', '1'],
}
function transcode(to: string): Transform {
  return async (a, o, progress) => {
    const { FFmpeg } = await import('@ffmpeg/ffmpeg')
    const ff = new FFmpeg()
    const stop = () => ff.terminate()
    const base = new URL(import.meta.env.BASE_URL, document.baseURI)
    o.signal?.throwIfAborted()
    const parts = await Promise.all(
      [0, 1].map(async (i) => {
        const r = await fetch(new URL('core-' + i + '.bin', base), { signal: o.signal })
        check(r.ok, 'Unable to load media engine.')
        return r.arrayBuffer()
      }),
    )
    const wasmURL = URL.createObjectURL(new Blob(parts, { type: 'application/wasm' }))
    let message = ''
    try {
      o.signal?.throwIfAborted()
      o.signal?.addEventListener('abort', stop)
      ff.on('progress', (e) => progress(0.15 + 0.84 * e.progress))
      ff.on('log', (e) => {
        if (/error|invalid|unknown|not found/i.test(e.message)) message = e.message
      })
      await ff.load({ coreURL: new URL('ffmpeg-core.js', base).href, wasmURL })
      progress(0.12)
      const input = 'input.' + a.format,
        output = 'output.' + to
      await ff.writeFile(input, await bytes(a))
      const args = ['-protocol_whitelist', 'file,pipe', '-i', input]
      if (o.start) args.push('-ss', String(o.start))
      if (o.duration && to !== 'png') args.push('-t', String(o.duration))
      if (audio.includes(to)) args.push('-vn')
      if (['mp3', 'ogg', 'm4a'].includes(to)) args.push('-b:a', (o.bitrate || 192) + 'k')
      const status = await ff.exec([...args, ...codecs[to], output])
      check(
        status === 0,
        message || 'Media conversion failed. Check the input, trim range and audio stream.',
      )
      const data = await ff.readFile(output)
      check(typeof data !== 'string' && data.length, 'No output. Check the trim range.')
      const type =
        to === 'png' || to === 'gif'
          ? 'image/' + to
          : audio.includes(to)
            ? 'audio/' + ({ mp3: 'mpeg', m4a: 'mp4' }[to] || to)
            : 'video/' + to
      return new Blob([new Uint8Array(data)], { type })
    } finally {
      o.signal?.removeEventListener('abort', stop)
      stop()
      URL.revokeObjectURL(wasmURL)
    }
  }
}
export function media({ node, edge }: Registry) {
  for (const f of [...audio, ...video]) {
    const isVideo = video.includes(f)
    node(f, isVideo ? 'video' : 'audio', undefined, f, false)
    for (const to of isVideo ? [...video, 'png', ...(f === 'gif' ? [] : audio)] : audio)
      edge(f, to, 'FFmpeg WASM', transcode(to), 6, to === 'png' ? 'direct' : 'both')
  }
}
