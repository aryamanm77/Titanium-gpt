import { mkdir, rename, readdir, rm } from 'node:fs/promises'
import { graph } from './engine/converters/index.js'
import { pack, safeName } from './engine/converters/archives.js'
import { materialize } from './engine/native.js'
import { check, type Asset, type Output } from './engine/types.js'
import { validate, type Work, type WorkerEvent } from './validation.js'

process.umask(0o077)
let previous = 0
function send(event: WorkerEvent) {
  if (event.phase === 'converting' && event.progress < previous) event.progress = previous
  previous = event.progress
  process.send?.(event)
}
async function run({ plan, files }: Work) {
  const list: Asset[] = []
  for (const [i, u] of files.entries()) list.push(await validate(u, plan.sources[i]))
  const jobs = ['merge', 'zip', 'tar.gz'].includes(plan.to) ? list.slice(0, 1) : list
  const outputs: Asset[] = []
  const total = jobs.length + (jobs.length > 1 ? 1 : 0)
  let index = 0
  for (const [i, a] of jobs.entries()) {
    const path = graph.plan(a.format, plan.to, plan.via)
    let last = -1
    const converted = await graph.run(a, path, { ...plan.options, batch: list }, (s) => {
      const progress = (i + s.progress) / total
      if (last === s.index && s.step < 1 && progress - previous < 0.002) return
      index = last = s.index
      send({ phase: 'converting', file: i, index, label: path[index].label, progress })
    })
    outputs.push(...(converted.entries ?? [converted]))
  }
  const ready =
    jobs.length > 1
      ? [
          await pack(outputs, 'zip', (n) =>
            send({
              phase: 'converting',
              index,
              file: jobs.length - 1,
              label: 'Packing ZIP',
              progress: (jobs.length + n) / total,
            }),
          ),
        ]
      : outputs
  await mkdir('results', { mode: 0o700 })
  const metadata: Output[] = [],
    paths: string[] = []
  let bytes = 0
  for (const [i, a] of ready.entries()) {
    bytes += a.blob.size
    check(bytes <= 256 * 1024 ** 2, 'Result exceeds 256 MiB.')
    const path = await materialize(a)
    const dest = 'results/' + i
    await rename(path, dest)
    paths.push(dest)
    metadata.push({ name: safeName(a.name), format: a.format, size: a.blob.size, index: i })
  }
  // Discard inputs, intermediates, native profiles and caches before publishing.
  for (const name of await readdir('.'))
    if (name !== 'results') await rm(name, { recursive: true, force: true })
  send({ phase: 'ready', progress: 1, index, file: jobs.length - 1, outputs: metadata, paths })
}
process.once('message', (work: Work) => {
  run(work)
    .catch((error) => {
      const detail = error instanceof Error ? error.message : 'Conversion failed.'
      const safe =
        detail.includes(process.cwd()) || /ENOENT|EACCES|ENOSPC/.test(detail)
          ? 'Conversion failed. Check the source and options.'
          : detail.slice(0, 220)
      send({ phase: 'failed', progress: previous, file: 0, index: 0, error: safe })
    })
    .finally(() => process.disconnect())
})
