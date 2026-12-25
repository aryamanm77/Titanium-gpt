import { cli, materialize, product, temp } from '../native.js'
import { check, type Registry } from '../types.js'
const audio = ['mp3', 'wav', 'ogg', 'm4a', 'flac'],
  video = ['mp4', 'webm', 'gif']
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
    'fast',
    '-pix_fmt',
    'yuv420p',
    '-vf',
    'pad=ceil(iw/2)*2:ceil(ih/2)*2',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
  ],
  webm: ['-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '6', '-c:a', 'libopus'],
  gif: ['-an', '-vf', 'fps=12'],
  png: ['-frames:v', '1'],
}
export function media({ node, edge }: Registry) {
  for (const f of [...audio, ...video]) {
    const movie = video.includes(f)
    node(f, movie ? 'video' : 'audio', undefined, f, false)
    for (const to of movie ? [...video, 'png', ...(f === 'gif' ? [] : audio)] : audio)
      edge(
        f,
        to,
        'FFmpeg',
        async (a, o, progress) => {
          const src = await materialize(a, f),
            dest = temp(to)
          const options = [
            '-protocol_whitelist',
            'file,pipe',
            '-format_whitelist',
            'mov,matroska,webm,mp3,ogg,flac,wav,gif',
          ]
          const info = JSON.parse(
            await cli('ffprobe', [
              '-v',
              'error',
              ...options,
              '-show_entries',
              'format=duration:stream=codec_type,width,height',
              '-of',
              'json',
              src,
            ]),
          )
          const isAudio = audio.includes(to)
          const streams = info.streams as { codec_type: string; width?: number; height?: number }[]
          check(
            streams.some((s) => s.codec_type === (isAudio ? 'audio' : 'video')),
            'Requested stream is missing.',
          )
          check(
            streams.every((s) => (s.width || 0) * (s.height || 0) <= 34_000_000),
            'Video dimensions exceed limit.',
          )
          const remaining = Number(info.format.duration) - (o.start || 0)
          check(
            !Number.isFinite(remaining) || remaining > 0,
            'Start must be before the end of the file.',
          )
          const duration = Math.min(remaining, o.duration || Infinity)
          const args = [
            '-nostdin',
            '-loglevel',
            'error',
            '-filter_threads',
            '2',
            '-threads',
            '2',
            ...options,
          ]
          if (o.start) args.push('-ss', String(o.start))
          args.push('-i', src)
          if (o.duration && to !== 'png') args.push('-t', String(o.duration))
          if (isAudio) args.push('-vn')
          if (['mp3', 'ogg', 'm4a'].includes(to)) args.push('-b:a', (o.bitrate || 192) + 'k')
          await cli(
            'ffmpeg',
            [...args, ...codecs[to], '-threads', '2', '-progress', 'pipe:1', dest],
            (line) => {
              if (line.startsWith('out_time_us=') && duration > 0)
                progress(Number(line.slice(12)) / 1e6 / duration)
            },
          )
          return product(a, to, dest)
        },
        5,
        to === 'png' ? 'direct' : 'both',
      )
  }
}
