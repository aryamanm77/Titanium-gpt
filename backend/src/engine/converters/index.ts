import { createHash } from 'node:crypto'
import { GraphRouter } from '../graphRouter.js'
import { web } from './web.js'
import { documents } from './documents.js'
import { data } from './data.js'
import { images } from './images.js'
import { vectors } from './vectors.js'
import { media } from './media.js'
import { subtitles } from './subtitles.js'
import { cryptoTools } from './crypto.js'
import { archives } from './archives.js'
import { geo } from './geo3d.js'
import { units } from './units.js'

export const graph = new GraphRouter()
for (const register of [web, documents, data, images, vectors, media, subtitles, geo, units])
  register(graph)
graph.node('zip', 'archives', 'ZIP', 'zip', false)
graph.node('tar.gz', 'archives', 'TAR.GZ', 'tar.gz', false)
cryptoTools(graph, graph.nodes, async (name, blob) => {
  const hash = createHash(name.replace('-', ''))
  for await (const chunk of blob.stream()) hash.update(chunk)
  return hash.digest('hex')
})
archives(graph, graph.nodes)
export const catalog = {
  nodes: [...graph.nodes.values()],
  edges: [...graph.edges.values()].flat().map(({ execute, ...e }) => e),
}
