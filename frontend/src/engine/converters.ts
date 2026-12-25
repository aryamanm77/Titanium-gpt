import { Topology, GraphRouter } from '../../../backend/src/engine/graphRouter'
import { units } from '../../../backend/src/engine/converters/units'
import { quick } from '../../../backend/src/engine/converters/crypto'
import { file, type FormatNode, type Edge } from './types'

const response = await fetch('/api/catalog')
if (!response.ok) throw new Error('Catalog unavailable')
const catalog: { nodes: FormatNode[]; edges: Edge[]; maxUpload: number; ttlSeconds: number } =
  await response.json()
export const graph = new Topology(catalog.nodes, catalog.edges)
export const maxUpload = catalog.maxUpload
export const ttlSeconds = catalog.ttlSeconds
export const local = new GraphRouter()
units(local)
quick(local)
local.node('json', 'data')
export const rasters = ['png', 'jpg', 'webp', 'avif', 'bmp', 'ico']
export const formats = [...graph.nodes.values()]
export const title = (id: string) => graph.nodes.get(id)?.title ?? id
export function detectText(text: string) {
  const s = text.trim()
  if (/^https?:\/\/\S+$/i.test(s)) return 'url'
  if (/^eyJ[\w-]+\.[\w-]+\.[\w-]*$/.test(s)) return 'jwt'
  if (/^WEBVTT/.test(s)) return 'vtt'
  if (/\d\d:\d\d:\d\d,\d{3}\s*-->/.test(s)) return 'srt'
  if (/^\[\d+:\d+/.test(s)) return 'lrc'
  if (/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(s)) return 'svg'
  if (/^<(\?xml|kml|gpx)/i.test(s))
    return s.includes('<kml') ? 'kml' : s.includes('<gpx') ? 'gpx' : 'xml'
  if (/^<(!doctype|[a-z]+[\s>])/i.test(s)) return 'html'
  if (/^[\[{]/.test(s))
    try {
      const obj = JSON.parse(s)
      return ['Feature', 'FeatureCollection'].includes(obj?.type) ? 'geojson' : 'json'
    } catch {
      return 'txt'
    }
  if (/^(#{1,6} |\*\*|```)/m.test(s)) return 'md'
  if (/^[^\n]+,[^\n]*\n[^\n]*,/.test(s)) return 'csv'
  return 'txt'
}
export async function detectFile(f: File) {
  const ext = f.name.split('.').pop()!.toLowerCase()
  const alias: Record<string, string> = {
    jpeg: 'jpg',
    markdown: 'md',
    yml: 'yaml',
    htm: 'html',
    bin: 'file',
    b64: 'base64',
    text: 'txt',
    m4v: 'mp4',
    oga: 'ogg',
  }
  let id = /\.(tar\.gz|tgz)$/i.test(f.name) ? 'tar.gz' : alias[ext] || ext
  const b = new Uint8Array(await f.slice(0, 100).arrayBuffer())
  const magic = String.fromCharCode(...b)
  if (magic.startsWith('%PDF-')) id = 'pdf'
  else if (magic.startsWith('\x89PNG')) id = 'png'
  else if (magic.startsWith('\xff\xd8')) id = 'jpg'
  else if (magic.startsWith('GIF8')) id = 'gif'
  else if (magic.startsWith('RIFF') && magic.slice(8, 12) === 'WEBP') id = 'webp'
  else if (magic.startsWith('RIFF') && magic.slice(8, 12) === 'WAVE') id = 'wav'
  else if (magic.startsWith('BM')) id = 'bmp'
  else if (magic.startsWith('fLaC')) id = 'flac'
  else if (magic.startsWith('OggS')) id = 'ogg'
  else if (magic.startsWith('ID3')) id = 'mp3'
  else if (magic.slice(4, 12) === 'ftypavif') id = 'avif'
  else if (magic.startsWith('PK\x03\x04') && !['docx', 'xlsx', 'pptx'].includes(id)) id = 'zip'
  else if (
    id === 'stl' &&
    b.length >= 84 &&
    84 + new DataView(b.buffer).getUint32(80, true) * 50 === f.size
  )
    id = 'stlb'
  else if (!graph.nodes.get(id)?.input || graph.nodes.get(id)?.group)
    id = f.type.startsWith('text/') ? 'txt' : 'file'
  return file(f.name, id, f)
}
