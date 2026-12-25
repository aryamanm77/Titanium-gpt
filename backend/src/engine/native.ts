import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { openAsBlob, createWriteStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { resolve } from 'node:path'
import { check, file, stem, type Asset } from './types.js'

// The worker process runs with its job directory as cwd. No user filename
// is ever used as a filesystem path or supplied to a native application.
export function temp(ext: string) {
  check(/^[a-z0-9.]+$/i.test(ext), 'Unsupported file suffix.')
  return resolve(randomUUID() + '.' + ext)
}
export async function materialize(a: Asset, ext = 'bin') {
  if (a.path) return a.path
  const path = temp(ext)
  await pipeline(a.blob.stream(), createWriteStream(path, { flags: 'wx', mode: 0o600 }))
  return path
}
export async function product(a: Asset, to: string, path: string, ext = to) {
  const s = await stat(path)
  check(s.isFile() && s.size > 0 && s.size <= 256 * 1024 ** 2, 'Missing or oversized result.')
  return { ...file(stem(a.name) + '.' + ext, to, await openAsBlob(path)), path }
}
type Command = 'ffmpeg' | 'ffprobe' | 'convert' | 'pdftoppm' | 'pdftotext' | 'libreoffice'
export function cli(command: Command, args: string[], onLine?: (line: string) => void) {
  return new Promise<string>((ok, fail) => {
    const proc = spawn('prlimit', ['--fsize=268435456', '--', command, ...args], {
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        TITANIUM_EGRESS_PROXY: undefined,
        OMP_NUM_THREADS: '2',
        MAGICK_THREAD_LIMIT: '2',
        MAGICK_MEMORY_LIMIT: '128MiB',
        MAGICK_DISK_LIMIT: '256MiB',
      },
    })
    let stdout = '',
      rest = ''
    proc.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      stdout = (stdout + chunk).slice(-65536)
      const lines = (rest + chunk).split(/[\r\n]/)
      rest = lines.pop()!.slice(-4096)
      if (onLine) lines.forEach(onLine)
    })
    proc.stderr.resume()
    proc.on('error', () => fail(new Error(command + ' could not start.')))
    proc.on('close', (code) =>
      code === 0
        ? ok(stdout)
        : fail(
            new Error(command + ' could not process this input. Check the file, format and options.'),
          ),
    )
  })
}
