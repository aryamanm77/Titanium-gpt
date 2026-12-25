import type { Options as Config, Edge } from '../engine/types'
import { rasters } from '../engine/converters'
import { graph } from '../engine/converters'
interface Props {
  path: Edge[]
  options: Config
  change: (o: Config) => void
}
export function Options({ path, options: o, change }: Props) {
  const first = path[0]?.from,
    to = path.at(-1)?.to,
    category = graph.nodes.get(first)?.category
  if (!to) return null
  const image = rasters.includes(to) && [...rasters, 'svg'].includes(first)
  const media = path.some((e) => e.engineName === 'FFmpeg')
  const subtitle = path.some((e) => e.engineName === 'Timecode')
  const field = (
    key: keyof Config,
    label: string,
    min = 0,
    max = 1e6,
    step = 1,
    placeholder = 'Auto',
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        value={String(o[key] ?? '')}
        onChange={(e) =>
          change({ ...o, [key]: e.target.value === '' ? undefined : e.target.valueAsNumber })
        }
      />
    </label>
  )
  return (
    <div className="options">
      {image && (
        <>
          {field('width', 'Width · px', 1, 16384)}
          {field('height', 'Height · px', 1, 16384)}
        </>
      )}
      {(image || category === 'documents') && ['jpg', 'avif', 'webp'].includes(to) && (
        <label>
          Quality · {o.quality}%
          <input
            type="range"
            min="1"
            max="100"
            value={o.quality}
            onChange={(e) => change({ ...o, quality: +e.target.value })}
          />
        </label>
      )}
      {path.some((e) => e.engineName === 'Poppler' && e.to !== 'txt') &&
        field('page', 'Page number', 1, 100000, 1, '1')}
      {to === 'rotate' && (
        <label>
          Rotate clockwise
          <select
            value={o.angle ?? 90}
            onChange={(e) => change({ ...o, angle: Number(e.target.value) as 90 | 180 | 270 })}
          >
            {[90, 180, 270].map((n) => (
              <option key={n} value={n}>
                {n}°
              </option>
            ))}
          </select>
        </label>
      )}
      {to === 'split' && (
        <label>
          Pages to extract
          <input
            placeholder="1,3-5"
            required
            value={o.pages ?? ''}
            onChange={(e) => change({ ...o, pages: e.target.value })}
          />
        </label>
      )}
      {first === 'xlsx' && path[0].to === 'csv' && field('sheet', 'Sheet number', 1, 10000, 1, '1')}
      {subtitle && field('offset', 'Time shift · ms', -86400000, 86400000, 1, '0')}
      {subtitle && first === 'txt' && <p>Each line receives a three-second cue.</p>}
      {subtitle && first === 'json' && <p>Use an array of start, end (milliseconds) and text fields.</p>}
      {media && (
        <>
          {field('start', to === 'png' ? 'Frame time · s' : 'Start · s', 0, 86400, 0.001, '0')}
          {to !== 'png' && field('duration', 'Duration · s', 0.001, 86400, 0.001, 'Full length')}
          {['mp3', 'ogg', 'm4a'].includes(to) && field('bitrate', 'Bitrate · kbps', 32, 320, 1, '192')}
        </>
      )}
      {graph.nodes.get(first)?.group === 'Typography' &&
        field('fontSize', 'Base size · px', 1, 1000, 0.1, '16')}
      {path.some((e) => e.from === 'url' && ['HTTP', 'Chromium'].includes(e.engineName)) && (
        <p>Fetches public pages only. Scripts are disabled during rendering.</p>
      )}
    </div>
  )
}
