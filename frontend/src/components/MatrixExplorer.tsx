import { useState } from 'react'
import {
  Globe,
  Files,
  Table2,
  Image,
  PenTool,
  AudioLines,
  Film,
  Captions,
  Code2,
  Archive,
  Box,
  Calculator,
  ArrowUpRight,
  Search,
  ChevronRight,
} from 'lucide-react'
import { motion } from 'framer-motion'
import { categories, type Category } from '../engine/types'
import { formats, graph, title } from '../engine/converters'
import { Dialog } from './Navbar'

export const icons = {
  web: Globe,
  documents: Files,
  data: Table2,
  images: Image,
  vectors: PenTool,
  audio: AudioLines,
  video: Film,
  subtitles: Captions,
  crypto: Code2,
  archives: Archive,
  geo: Box,
  units: Calculator,
}
export const groups = Object.keys(categories) as Category[]
const examples: Record<Category, string> = {
  web: 'URL, HTML, QR',
  documents: 'PDF, DOCX, PPTX',
  data: 'CSV, JSON, XLSX',
  images: 'PNG, JPG, WebP',
  vectors: 'SVG, palettes, px',
  audio: 'MP3, WAV, FLAC',
  video: 'MP4, WebM, GIF',
  subtitles: 'SRT, VTT, LRC',
  crypto: 'Base64, HEX, SHA',
  archives: 'ZIP, TAR.GZ, extract',
  geo: 'OBJ, STL, GeoJSON',
  units: 'Length, mass, time',
}
export interface Preset {
  from: string
  to: string
}
export function MatrixExplorer({ choose }: { choose: (value: Preset) => void }) {
  const [query, search] = useState(''),
    [category, select] = useState<Category>()
  const [filter, find] = useState('')
  const matches = groups.filter((c) =>
    (
      categories[c] +
      ' ' +
      examples[c] +
      ' ' +
      formats
        .filter((n) => n.category === c)
        .map((n) => [n.title, n.id, n.group].join(' '))
        .join(' ')
    )
      .toLowerCase()
      .includes(query.toLowerCase()),
  )
  const list = category
    ? formats
        .filter((n) => n.input && n.category === category)
        .flatMap((n) =>
          (graph.edges.get(n.id) ?? [])
            .filter(
              (e) =>
                graph.nodes.get(e.to)?.category === category ||
                !['crypto', 'archives'].includes(graph.nodes.get(e.to)!.category),
            )
            .map((e) => ({ from: n.id, to: e.to })),
        )
    : []
  if (category === 'archives') list.unshift({ from: 'file', to: 'zip' }, { from: 'file', to: 'tar.gz' })
  if (category === 'vectors')
    list.push(
      { from: 'png', to: 'palette-hex' },
      { from: 'jpg', to: 'palette-json' },
      { from: 'jpg', to: 'palette-rgb' },
    )
  const found = list.filter((e) =>
    (title(e.from) + ' ' + title(e.to) + ' ' + (graph.nodes.get(e.from)?.group || ''))
      .toLowerCase()
      .includes(filter.toLowerCase()),
  )
  return (
    <section id="matrix">
      <div className="section-head">
        <h2>Conversion Matrix</h2>
        <label className="search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search categories"
            value={query}
            placeholder="Search formats..."
            onChange={(e) => search(e.target.value)}
          />
        </label>
      </div>
      <div className="matrix-grid">
        {matches.map((c, i) => {
          const Icon = icons[c]
          return (
            <motion.button
              key={c}
              initial={{ opacity: 0, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '40px' }}
              transition={{ delay: (i % 4) * 0.045 }}
              className="category"
              onClick={() => {
                find('')
                select(c)
              }}
            >
              <Icon size={23} />
              <ArrowUpRight size={17} className="corner" />
              <strong>{categories[c]}</strong>
              <small>{examples[c]}</small>
            </motion.button>
          )
        })}
      </div>
      {!matches.length && <p className="empty">No matching categories.</p>}
      {category && (
        <Dialog name={categories[category]} close={() => select(undefined)}>
          <label className="search">
            <Search size={16} />
            <input
              autoFocus
              type="search"
              placeholder="Search conversions..."
              value={filter}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <div className="scroll-list">
            {found.map((e, i) => (
              <button
                className="row"
                key={i}
                onClick={() => {
                  choose(e)
                  select(undefined)
                }}
              >
                <span>
                  {title(e.from)} → {title(e.to)}
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
            {!found.length && <p className="empty">No conversions found.</p>}
          </div>
        </Dialog>
      )}
    </section>
  )
}
