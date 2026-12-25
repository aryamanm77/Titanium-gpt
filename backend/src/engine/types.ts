export const categories = {
  web: 'Web & Links',
  documents: 'Text & Documents',
  data: 'Spreadsheets & Data',
  images: 'Images & Raster',
  vectors: 'Vectors & Design',
  audio: 'Audio & Voice',
  video: 'Video & Animation',
  subtitles: 'Subtitles & Timecode',
  crypto: 'Code & Binaries',
  archives: 'Archives & Disks',
  geo: '3D, CAD & GIS',
  units: 'Math, Units & Science',
} as const
export type Category = keyof typeof categories
export type Format = string
export interface FormatNode {
  id: Format
  title: string
  category: Category
  extension: string
  text: boolean
  input: boolean
  group?: string
}
export interface Asset {
  format: Format
  name: string
  blob: Blob
  entries?: Asset[]
  path?: string
  retrieve?: () => Promise<Blob>
  dispose?: () => void
  length?: number
}
export interface Options {
  angle?: 90 | 180 | 270
  quality?: number
  width?: number
  height?: number
  offset?: number
  start?: number
  duration?: number
  bitrate?: number
  page?: number
  pages?: string
  sheet?: number
  fontSize?: number
  batch?: Asset[]
  signal?: AbortSignal
}
export type Progress = (value: number) => void
export interface RouteEdge {
  from: Format
  to: Format
  cost: number
  label: string
  engineName: string
  terminal?: boolean
  directOnly?: boolean
}
export interface Edge extends RouteEdge {
  execute: (input: Asset, options: Options, onProgress: Progress) => Promise<Asset>
}
export interface Output {
  name: string
  format: string
  size: number
  index: number
}
export interface JobState {
  phase: 'uploading' | 'queued' | 'converting' | 'ready' | 'failed'
  progress: number
  index: number
  file: number
  label?: string
  error?: string
  outputs?: Output[]
}
export interface PipelineState {
  phase?: JobState['phase'] | 'downloading' | 'local'

  index: number
  progress: number
  step: number
  input: number
  output?: number
  status: 'running' | 'done' | 'error'
  error?: string
}
export interface Registry {
  node: (
    id: string,
    category: Category,
    title?: string,
    extension?: string,
    text?: boolean,
    input?: boolean,
    group?: string,
  ) => void
  edge: (
    from: string,
    to: string,
    engine: string,
    convert: Transform,
    cost?: number,
    scope?: 'terminal' | 'direct' | 'both',
    label?: string,
  ) => void
}
export type Transform = (
  input: Asset,
  options: Options,
  progress: Progress,
) => Promise<Blob | string | Asset>
export const bytes = async (a: Asset) => new Uint8Array(await a.blob.arrayBuffer())
export const read = async (a: Asset) => a.blob.text()
export const pretty = (data: unknown) => JSON.stringify(data, null, 2)
export const stem = (name: string) => name.replace(/\.[^.]+$/, '')
export const file = (name: string, format: string, blob: Blob, entries?: Asset[]): Asset => ({
  name,
  format,
  blob,
  entries,
})
export function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
export const size = (n: number) => {
  const k = Math.min(4, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)))
  return (n / 1024 ** k).toFixed(k ? 1 : 0) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][k]
}
