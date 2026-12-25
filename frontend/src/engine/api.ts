import {
  file,
  check,
  type Asset,
  type Options,
  type PipelineState,
  type JobState,
  type Edge,
  type Output,
} from './types'
import { maxUpload } from './converters'

interface Job {
  id: string
  token: string
  paths: Edge[][]
}
function transfer(
  job: Job,
  route: string,
  body: FormData | null,
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  return new Promise<Blob>((resolve, reject) => {
    signal.throwIfAborted()
    const req = new XMLHttpRequest()
    const cancel = () => req.abort()
    req.open(body ? 'POST' : 'GET', '/api/jobs/' + job.id + route)
    req.setRequestHeader('Authorization', 'Bearer ' + job.token)
    req.responseType = 'blob'
    req.timeout = 180000
    signal.addEventListener('abort', cancel, { once: true })
    req.onloadend = () => signal.removeEventListener('abort', cancel)
    const track = body ? req.upload : req
    track.onprogress = (e) => {
      if (e.lengthComputable) progress(e.loaded / e.total)
    }
    req.onabort = () => reject(new DOMException('Cancelled', 'AbortError'))
    req.onerror = req.ontimeout = () => reject(new Error('Transfer failed. Please retry.'))
    req.onload = async () => {
      if (req.status >= 200 && req.status < 300) return resolve(req.response)
      const message = await (req.response as Blob)?.text()
      try {
        reject(new Error(JSON.parse(message).error || 'Transfer rejected.'))
      } catch {
        reject(new Error('Transfer rejected. The job may have expired.'))
      }
    }
    req.send(body)
  })
}

async function stream(job: Job, signal: AbortSignal, report: (state: JobState) => void) {
  const r = await fetch('/api/jobs/' + job.id + '/events', {
    headers: { Authorization: 'Bearer ' + job.token },
    signal,
  })
  check(r.ok && r.body, 'Job missing or expired.')
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) throw new Error('Progress connection closed unexpectedly.')
      const parts = (buffer + value).split('\n\n')
      buffer = parts.pop()!
      for (const part of parts) {
        if (!part.startsWith('data: ')) continue
        const s: JobState = JSON.parse(part.slice(6))
        if (s.phase === 'failed') throw new Error(s.error || 'Conversion failed.')
        if (s.phase === 'ready' && s.outputs) return s.outputs
        if (s.phase !== 'uploading') report(s)
      }
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

const mime: Record<string, string> = {
  png: 'image/png',
  'qr-png': 'image/png',
  screenshot: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
}
export async function convert(
  list: Asset[],
  to: string,
  via: string[],
  options: Options,
  signal: AbortSignal,
  update: (state: PipelineState, label: string, path?: Edge[]) => void,
) {
  const total = list.reduce((sum, f) => sum + f.blob.size, 0)
  check(total <= maxUpload && list.length <= 20, 'The batch exceeds the upload limit.')
  const set = (
    phase: PipelineState['phase'],
    progress: number,
    label: string,
    index = 0,
    path?: Edge[],
  ) => {
    if (!signal.aborted)
      update({ phase, progress, index, step: progress, input: total, status: 'running' }, label, path)
  }
  set('uploading', 0, 'Uploading')
  const response = await fetch('/api/jobs', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sources: list.map((a) => a.format), to, via, options }),
  })
  if (!response.ok)
    throw new Error(
      (await response.json().catch(() => null))?.error ||
        'Cannot create a job. Check your options and try again.',
    )
  const job: Job = await response.json()
  const dispose = () => {
    void fetch('/api/jobs/' + job.id, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + job.token },
      keepalive: true,
    }).catch(() => {})
  }
  let keep = false
  try {
    const body = new FormData()
    for (const a of list) body.append('files', a.blob, a.name)
    await transfer(job, '/files', body, signal, (n) => set('uploading', n, 'Uploading'))
    const outputs = await stream(job, signal, (s) => {
      const label =
        s.phase === 'queued'
          ? 'Queued'
          : (list.length > 1 ? 'File ' + (s.file + 1) + ' · ' : '') + (s.label || 'Processing')
      set(s.phase, s.progress, label, s.index, job.paths[s.file])
    })
    const get = async (item: Output) => {
      const raw = await transfer(job, '/download/' + item.index, null, signal, (n) =>
        set('downloading', n, 'Downloading', job.paths[0].length - 1),
      )
      return raw.slice(0, raw.size, mime[item.format] || 'application/octet-stream')
    }
    if (to === 'extract') {
      keep = true
      const entries = outputs.map((item) => ({
        ...file(item.name, item.format, new Blob()),
        length: item.size,
        retrieve: () => transfer(job, '/download/' + item.index, null, signal, () => {}),
      }))
      return { ...file('Extracted files', 'extract', new Blob(), entries), dispose }
    }
    set('downloading', 0, 'Downloading', job.paths[0].length - 1)
    const item = outputs[0]
    return file(item.name, item.format, await get(item))
  } finally {
    if (!keep) dispose()
  }
}
