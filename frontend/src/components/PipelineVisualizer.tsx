import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { ArrowRight, Download, Copy, Check, Plus, X, AlertTriangle } from 'lucide-react'
import { size, type Asset, type Edge, type PipelineState } from '../engine/types'
import { graph, title } from '../engine/converters'

async function download(a: Asset) {
  const link = document.createElement('a')
  link.download = a.name.replace(/[/\\]/g, '_')
  link.href = URL.createObjectURL(a.retrieve ? await a.retrieve() : a.blob)
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
function Result({ asset: a }: { asset: Asset }) {
  const [url, set] = useState(''),
    [text, read] = useState(''),
    [copied, copy] = useState(''),
    [notice, notify] = useState('')
  async function save(entry: Asset) {
    try {
      notify('')
      await download(entry)
    } catch {
      notify('Download unavailable. The job may have expired.')
    }
  }
  const isText = graph.nodes.get(a.format)?.text
  const image = a.blob.type.startsWith('image/') && a.format !== 'svg'
  useEffect(() => {
    let active = true
    const objectURL = image ? URL.createObjectURL(a.blob) : ''
    set(objectURL)
    if (isText)
      a.blob
        .slice(0, 32000)
        .text()
        .then((t) => {
          if (active) read(t)
        })
    return () => {
      active = false
      if (objectURL) URL.revokeObjectURL(objectURL)
    }
  }, [a, image, isText])
  async function clipboard() {
    try {
      await navigator.clipboard.writeText(await a.blob.text())
      copy('Copied')
    } catch {
      copy('Copy unavailable')
    }
    setTimeout(() => copy(''), 2500)
  }
  return (
    <div className="result">
      {url && <img src={url} alt="Conversion result" />}
      {isText && (
        <pre>
          {text}
          {a.blob.size > 32000 ? '\n… Preview limited to 32 KB' : ''}
        </pre>
      )}
      {!a.entries && (
        <div className="flex flex-wrap gap-3 items-center">
          <span className="mono mr-auto truncate">{a.name}</span>
          {isText && (
            <button className="secondary" type="button" onClick={clipboard}>
              {copied ? <Check size={16} /> : <Copy size={16} />}
              {copied || 'Copy'}
            </button>
          )}
          <button className="primary" type="button" onClick={() => save(a)}>
            <Download size={17} />
            Download
          </button>
        </div>
      )}
      {notice && (
        <p role="alert" className="error">
          {notice}
        </p>
      )}
      {a.entries && (
        <div className="scroll-list">
          {a.entries.map((e, i) => (
            <button type="button" key={i} className="row" onClick={() => save(e)}>
              <span className="truncate">{e.name}</span>
              <span className="mono ml-auto">{size(e.length ?? e.blob.size)}</span>
              <Download size={16} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
interface Props {
  path: Edge[]
  state?: PipelineState
  result?: Asset
  error: string
  add?: () => void
  clear?: () => void
  batch?: string
}
export function PipelineVisualizer({ path, state: s, result, error, add, clear, batch }: Props) {
  const delta =
    s?.input && s.output !== undefined ? Math.round((s.output / s.input - 1) * 100) : undefined
  return (
    <section aria-live="polite">
      {path.length > 0 && (
        <div className="pipeline">
          <div className="flex gap-3 items-center flex-wrap">
            <span className="micro mr-auto">{batch || 'Conversion pipeline'}</span>
            {add && (
              <button className="inline-flex items-center gap-1" type="button" onClick={add}>
                <Plus size={14} />
                Add step
              </button>
            )}
            {clear && (
              <button className="inline-flex items-center gap-1" type="button" onClick={clear}>
                <X size={14} />
                Clear steps
              </button>
            )}
            {s && (
              <span className="mono text-ice">
                {s.status === 'done'
                  ? 'Complete'
                  : s.status === 'error'
                    ? 'Stopped'
                    : Math.floor(s.progress * 100) + '%'}
              </span>
            )}
          </div>
          <div className="flow">
            <span>{title(path[0].from)}</span>
            {path.map((e, i) => (
              <motion.div
                key={i + e.to}
                className="flex items-center gap-2"
                initial={{ scale: 0.94 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring' }}
              >
                <small>{e.engineName}</small>
                <ArrowRight size={15} />
                <span data-on={s && s.index >= i}>{title(e.to)}</span>
              </motion.div>
            ))}
          </div>
          {s && s.phase !== 'local' && (
            <div className="steps">
              {['Upload', 'Processing', 'Download'].map((name, i) => {
                const current =
                  s.phase === 'ready'
                    ? 3
                    : s.phase === 'downloading'
                      ? 2
                      : s.phase === 'uploading'
                        ? 0
                        : 1
                const fraction = i < current ? 1 : i === current ? s.progress : 0
                return (
                  <div key={name} data-current={current === i}>
                    <span>{name}</span>
                    <div className="track">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: fraction * 100 + '%' }}
                        transition={{ duration: 0.16 }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {s?.output !== undefined && s.status === 'done' && (
            <div className="mono mt-3">
              {size(s.input)} → {size(s.output)}{' '}
              {delta !== undefined && ' (' + (delta > 0 ? '+' : '') + delta + '%)'}
            </div>
          )}
          {result && <Result asset={result} />}
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          <AlertTriangle size={17} />
          {error}
        </p>
      )}
    </section>
  )
}
