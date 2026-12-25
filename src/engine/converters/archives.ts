import { file, stem, check, type Registry, type Asset, type FormatNode, type Progress } from '../types'
export async function pack(files: Asset[], progress: Progress = () => {}) {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  for (const a of files) {
    let name = a.name.replace(/[/\\]/g, '_'),
      i = 1
    while (zip.file(name)) name = i++ + '-' + a.name.replace(/[/\\]/g, '_')
    zip.file(name, a.blob)
  }
  return file(
    'titanium.zip',
    'zip',
    await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }, (m) => progress(m.percent / 100)),
  )
}
export function archives({ node, edge }: Registry, nodes: Map<string, FormatNode>) {
  node('extract', 'archives', 'Extract ZIP', 'zip', false, false)
  for (const f of nodes.values())
    if (f.input && f.category !== 'units' && !f.group)
      edge(f.id, 'zip', 'JSZip', async (a, o, p) => pack(o.batch || [a], p), 2, 'both')
  edge(
    'zip',
    'extract',
    'JSZip',
    async (a, o, p) => {
      const { default: JSZip } = await import('jszip')
      const archive = await JSZip.loadAsync(a.blob)
      const files = Object.values(archive.files).filter((v) => !v.dir)
      check(files.length && files.length <= 2000, 'ZIP must contain between 1 and 2,000 files.')
      const entries: Asset[] = []
      let total = 0
      for (const [i, v] of files.entries()) {
        o.signal?.throwIfAborted()
        const max = 256 * 1024 * 1024
        const declared = (v as unknown as { _data?: { uncompressedSize: number } })._data
          ?.uncompressedSize
        check((declared ?? 0) + total <= max, 'Expanded ZIP exceeds 256 MiB.')
        const blob = await v.async('blob')
        total += blob.size
        check(total <= max, 'Expanded ZIP exceeds 256 MiB.')
        entries.push(file(v.name, 'file', blob))
        p((i + 1) / files.length)
      }
      return file(stem(a.name) + '.zip', 'extract', a.blob, entries)
    },
    1,
    'both',
  )
}
