import { fileTypeFromFile } from 'file-type'
import { z } from 'zod'
import { openAsBlob } from 'node:fs'
import { rename } from 'node:fs/promises'
import unzipper from 'unzipper'
import { graph } from './engine/converters/index.js'
import { safeName } from './engine/converters/archives.js'
import { check, file, type Asset, type JobState } from './engine/types.js'
import { temp } from './engine/native.js'

const number = (min: number, max: number) => z.number().finite().min(min).max(max).optional()
const integer = (min: number, max: number) => z.number().int().min(min).max(max).optional()
const format = z
  .string()
  .min(1)
  .max(32)
  .refine((f) => graph.nodes.has(f))
const input = format.refine((f) => graph.nodes.get(f)?.input === true)
export const schema = z
  .strictObject({
    sources: z.array(input).min(1).max(20),
    to: format,
    via: z.array(input).max(4).default([]),
    options: z
      .strictObject({
        width: integer(1, 16384),
        height: integer(1, 16384),
        quality: integer(1, 100),
        fontSize: number(0.01, 1000),
        page: integer(1, 100000),
        sheet: integer(1, 10000),
        pages: z
          .string()
          .max(512)
          .regex(/^[\d, -]+$/)
          .optional(),
        angle: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
        offset: integer(-86400000, 86400000),
        duration: number(0.001, 86400),
        start: number(0, 86400),
        bitrate: integer(32, 320),
      })
      .default({}),
  })
  .refine(({ sources, to, via }) => {
    if (['merge', 'zip', 'tar.gz', 'extract'].includes(to) && via.length) return false
    if (to === 'merge' && (sources.length < 2 || sources.some((f) => f !== 'pdf'))) return false
    if (to === 'extract' && sources.length !== 1) return false
    if (via.some((f) => ['zip', 'tar.gz'].includes(f))) return false
    return sources.every((f) => graph.plan(f, to, via).length > 0)
  })
export type Plan = z.infer<typeof schema>
export interface Upload {
  path: string
  name: string
  mime: string
}
export interface Work {
  plan: Plan
  files: Upload[]
}
export interface WorkerEvent extends JobState {
  paths?: string[]
}

const signatures: Record<string, string[]> = {
  jpg: ['jpg'],
  mp3: ['mp3'],
  wav: ['wav'],
  mp4: ['mp4'],
  m4a: ['m4a', 'mp4'],
  ogg: ['ogg', 'oga', 'opus'],
  'tar.gz': ['tar.gz'],
  stlb: ['stl'],
  zip: ['zip', 'docx', 'pptx', 'xlsx'],
  webm: ['webm'],
}
const office: Record<string, string> = {
  docx: 'word/document.xml',
  xlsx: 'xl/workbook.xml',
  pptx: 'ppt/presentation.xml',
}
const alternate: Record<string, string[]> = {
  jpg: ['image/pjpeg'],
  ico: ['image/x-icon', 'image/vnd.microsoft.icon'],
  bmp: ['image/x-ms-bmp'],
  wav: ['audio/wave', 'audio/x-wav'],
  m4a: ['audio/x-m4a', 'audio/mp4'],
  ogg: ['application/ogg', 'audio/ogg'],
  mp3: ['audio/mp3'],
  flac: ['audio/x-flac'],
  zip: ['application/x-zip-compressed'],
  'tar.gz': ['application/x-gzip', 'application/x-tar'],
}
const textTypes: Record<string, string[]> = {
  html: ['text/html', 'application/xhtml+xml'],
  url: ['text/uri-list'],
  csv: ['text/csv', 'text/comma-separated-values', 'application/csv', 'application/vnd.ms-excel'],
  json: ['application/json', 'text/json'],
  geojson: ['application/json', 'application/geo+json'],
  yaml: ['text/yaml', 'application/yaml', 'application/x-yaml', 'text/x-yaml'],
  md: ['text/markdown', 'text/x-markdown'],
  svg: ['image/svg+xml', 'application/xml', 'text/xml'],
  xml: ['application/xml', 'text/xml'],
  jwt: ['application/jwt'],
  kml: ['application/vnd.google-earth.kml+xml', 'application/xml', 'text/xml'],
  gpx: ['application/gpx+xml', 'application/xml', 'text/xml'],
  obj: ['model/obj', 'text/x-wavefront-obj'],
  stl: ['model/stl', 'application/sla'],
  srt: ['application/x-subrip', 'text/srt'],
  vtt: ['text/vtt'],
  lrc: ['text/lrc'],
}
async function checkOffice(path: string, f: string) {
  const zip = await unzipper.Open.file(path)
  const all = zip.files
  check(
    all.length <= 8000 && all.reduce((sum, v) => sum + v.uncompressedSize, 0) <= 256 * 1024 ** 2,
    'Office package exceeds expansion limit.',
  )
  check(
    all.some((e) => e.path === office[f]) && all.some((e) => e.path === '[Content_Types].xml'),
    'Invalid Office package.',
  )
  for (const item of all) {
    check(
      !/(vbaProject\.bin|\/embeddings\/|externalLinks\/)/i.test(item.path),
      'Embedded objects, macros and workbook links are disabled.',
    )
    if (!item.path.endsWith('.rels')) continue
    check(item.uncompressedSize <= 1024 * 1024, 'Large relationship file.')
    const rels = (await item.buffer()).toString()
    check(
      !/<!DOCTYPE/i.test(rels) &&
        !rels
          .match(/<Relationship\b[^>]+>/gi)
          ?.some((r) => /TargetMode\s*=\s*["']External/i.test(r) && !r.includes('/hyperlink')),
      'External Office resources are disabled.',
    )
  }
}

export async function validate(u: Upload, f: string): Promise<Asset> {
  const node = graph.nodes.get(f)!
  const path = temp(node.extension)
  await rename(u.path, path)
  const blob = await openAsBlob(path)
  check(blob.size > 0, 'Empty input.')
  if (f === 'file') return { ...file(safeName(u.name), f, blob), path }
  const mime = u.mime.toLowerCase()
  const generic = ['application/octet-stream', ''].includes(mime)
  if (node.text) {
    check(blob.size <= 16 * 1024 ** 2, 'Text input exceeds 16 MiB.')
    check(
      generic || mime === 'text/plain' || textTypes[f]?.includes(mime),
      'Incompatible text MIME type.',
    )
    const s = new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer())
    check(!s.includes('\0'), 'Binary content in text input.')
    if (f === 'svg')
      check(
        /^(?:\s*<\?xml[^>]*>)?\s*<svg[\s>]/i.test(s) &&
          !/<!(DOCTYPE|ENTITY)|<(script|foreignObject)\b|(?:href|src)\s*=\s*["'](?!#)/i.test(s),
        'Use a self-contained SVG without active content.',
      )
    if (f === 'json' || f === 'geojson') JSON.parse(s)
    if (f === 'url')
      check(
        s.length <= 4096 && /^https?:\/\/\S+$/i.test(s.trim()) && URL.canParse(s.trim()),
        'Expected an HTTP or HTTPS URL.',
      )
  } else if (f === 'stlb') {
    check(generic || ['model/stl', 'application/sla'].includes(mime), 'Invalid mesh MIME type.')
    const head = new DataView(await blob.slice(0, 84).arrayBuffer())
    check(blob.size >= 84 && 84 + 50 * head.getUint32(80, true) === blob.size, 'Invalid binary STL.')
  } else {
    const detected = await fileTypeFromFile(path)
    check(
      detected && (signatures[f] || [f]).includes(detected.ext),
      'File signature does not match ' + node.title + '.',
    )
    check(
      generic ||
        mime === detected.mime ||
        alternate[f]?.includes(mime) ||
        Boolean(office[f] && mime === 'application/zip'),
      'Declared MIME type does not match file.',
    )
    if (office[f]) await checkOffice(path, f)
  }
  return { ...file(safeName(u.name), f, blob), path }
}
