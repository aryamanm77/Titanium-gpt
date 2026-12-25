import { ZipArchive, TarArchive } from 'archiver'
import unzipper from 'unzipper'
import tar from 'tar-stream'
import { createGunzip } from 'node:zlib'
import { createWriteStream, createReadStream, openAsBlob } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { check, file, type Asset, type FormatNode, type Progress, type Registry } from '../types.js'
import { temp, materialize } from '../native.js'

export function safeName(name: string) {
  const clean = name
    .split(/[\\/]/)
    .pop()!
    .normalize('NFC')
    .replace(/[\p{C}<>:"|?*]/gu, '_')
    .replace(/^[.\s-]+|[.\s]+$/g, '')
  return Array.from(clean).slice(0, 120).join('') || 'file'
}
export async function pack(files: Asset[], to = 'zip', progress: Progress = () => {}) {
  const path = temp(to)
  const ar = to === 'zip' ? new ZipArchive({ zlib: { level: 6 } }) : new TarArchive({ gzip: true })
  const names = new Set<string>()
  for (const [i, a] of files.entries()) {
    let name = safeName(a.name)
    while (names.has(name)) name = i + 1 + '-' + name
    names.add(name)
    ar.file(await materialize(a), { name })
  }
  ar.on('progress', (p) => progress(p.entries.processed / files.length))
  ar.on('warning', (e) => ar.destroy(e))
  const writing = pipeline(ar, createWriteStream(path, { flags: 'wx' }))
  await Promise.all([writing, ar.finalize()])
  return { ...file('titanium.' + to, to, await openAsBlob(path)), path }
}
async function unpack(a: Asset, p: Progress) {
  const path = await materialize(a),
    entries: Asset[] = []
  let total = 0
  const max = 256 * 1024 ** 2
  async function add(name: string, size: number, stream: AsyncIterable<Uint8Array>) {
    check(
      entries.length < 1000 && size >= 0 && size + total <= max,
      'Archive exceeds extraction limits.',
    )
    check(!/(^|[\\/])\.\.([\\/]|$)|^[\\/]|^[A-Za-z]:/.test(name), 'Unsafe archive path.')
    const out = temp('entry')
    await pipeline(
      stream,
      new Transform({
        transform(chunk, _, cb) {
          total += chunk.length
          if (total > max) cb(new Error('Archive expanded above 256 MiB.'))
          else cb(null, chunk)
        },
      }),
      createWriteStream(out, { flags: 'wx' }),
    )
    const blob = await openAsBlob(out)
    check(blob.size === size, 'Incomplete archive entry.')
    entries.push({ ...file(safeName(name), 'file', blob), path: out })
  }
  if (a.format === 'zip') {
    const zip = await unzipper.Open.file(path)
    check(zip.files.length <= 1000, 'Archive contains too many entries.')
    for (const [i, v] of zip.files.entries()) {
      if (v.type === 'File') await add(v.path, v.uncompressedSize, v.stream())
      p((i + 1) / zip.files.length)
    }
  } else {
    const extract = tar.extract()
    let count = 0
    extract.on('entry', (h, stream, next) => {
      if (++count > 1000) return next(new Error('Archive contains too many entries.'))
      if (h.type === 'directory') {
        stream.resume()
        next()
        return
      }
      if (h.type !== 'file') return next(new Error('Only regular files can be extracted.'))
      add(h.name, h.size || 0, stream as unknown as AsyncIterable<Uint8Array>).then(() => next(), next)
    })
    const src = createReadStream(path)
    src.on('data', () => p(src.bytesRead / a.blob.size))
    await pipeline(src, createGunzip(), extract)
  }
  check(entries.length, 'No files in archive.')
  return { ...a, format: 'extract', entries }
}
export function archives({ node, edge }: Registry, nodes: Map<string, FormatNode>) {
  node('extract', 'archives', 'Extract files', 'zip', false, false)
  for (const n of nodes.values())
    if (n.input && !n.group)
      for (const to of ['zip', 'tar.gz'])
        edge(n.id, to, 'Archiver', (a, o, p) => pack(o.batch || [a], to, p), 2, 'both')
  for (const f of ['zip', 'tar.gz'])
    edge(f, 'extract', f === 'zip' ? 'Unzipper' : 'Tar', async (a, _, p) => unpack(a, p), 2, 'both')
}
