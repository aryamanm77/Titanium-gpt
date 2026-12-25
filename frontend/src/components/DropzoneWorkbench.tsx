import { useState, useRef, useMemo, useEffect, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import {
  File,
  Type,
  Link2,
  Ruler,
  RotateCcw,
  Upload,
  ArrowRight,
  ArrowRightLeft,
  ChevronDown,
  ScanLine,
  X,
  Plus,
  LoaderCircle,
  LockKeyhole,
  Server,
} from 'lucide-react'
import { graph, formats, title, detectFile, detectText } from '../engine/converters'
import { local, maxUpload, ttlSeconds } from '../engine/converters'
import { convert } from '../engine/api'
import { file, size, type Asset, type PipelineState, type Options as Config } from '../engine/types'
import { Options } from './Options'
import { PipelineVisualizer } from './PipelineVisualizer'
import { FormatPicker } from './FormatPicker'
import type { Preset } from './MatrixExplorer'
import type { Recent } from './Navbar'

const modes = { Files: File, Text: Type, URL: Link2, Units: Ruler }
type Mode = keyof typeof modes
interface Props {
  preset?: Preset
  quality: number
  record: (r: Recent) => void
}
const sources = formats.filter((f) => f.input)
const samples: Record<string, string> = {
  'hex-color': '#38BDF8',
  rgb: '56, 189, 248',
  hsl: '198, 93%, 60%',
  cmyk: '77, 24, 0, 3',
  dd: '37.7749, -122.4194',
  dms: '37° 46′ 29″ N, 122° 25′ 10″ W',
  iso: '2026-01-01T12:00:00Z',
  unix: '1767268800',
  local: '2026-01-01 12:00:00',
}
function modeFor(f: string): Mode {
  const n = graph.nodes.get(f)
  return n?.group ? 'Units' : f === 'url' ? 'URL' : n?.text ? 'Text' : 'Files'
}
export function DropzoneWorkbench({ preset, quality, record }: Props) {
  const [mode, setMode] = useState<Mode>('Files'),
    [files, setFiles] = useState<Asset[]>([]),
    [value, setValue] = useState('')
  const [source, setSource] = useState(''),
    [to, target] = useState(''),
    [via, steps] = useState<string[]>([])
  const [dialog, open] = useState(''),
    [drag, hover] = useState(false),
    [options, config] = useState<Config>({})
  const [state, status] = useState<PipelineState>(),
    [result, output] = useState<Asset>(),
    [error, warn] = useState(''),
    [batch, stage] = useState('')
  const input = useRef<HTMLInputElement>(null),
    controller = useRef<AbortController | null>(null),
    readToken = useRef(0)
  const busy = !!controller.current
  const auto =
    mode === 'Files'
      ? files[0]?.format
      : mode === 'URL'
        ? 'url'
        : mode === 'Text' && value
          ? detectText(value)
          : ''
  const from = source || auto || ''
  const mixed = !source && files.some((a) => a.format !== from)
  const routes = useMemo(() => graph.routes(from), [from])
  const targets = useMemo(() => {
    const rest = mixed ? [...new Set(files.map((f) => f.format))].map((f) => graph.routes(f)) : []
    return formats.filter((n) =>
      !from
        ? [...graph.edges.values()].some((es) => es.some((e) => e.to === n.id))
        : routes.has(n.id) && (!mixed || rest.every((r) => r.has(n.id))),
    )
  }, [routes, from, files, mixed])
  const path = useMemo(() => (from && to ? graph.plan(from, to, via) : []), [from, to, via])
  const [activePath, showPath] = useState<typeof path>()
  const instant = !mixed && files.length <= 1 && via.length === 0 && local.route(from, to).length > 0
  useEffect(() => () => result?.dispose?.(), [result])
  function clean() {
    showPath(undefined)
    output(undefined)
    status(undefined)
    warn('')
    stage('')
  }
  function reset(next: Mode = 'Files', f = '', t = '') {
    controller.current?.abort()
    controller.current = null
    readToken.current++
    clean()
    setMode(next)
    setValue('')
    setFiles([])
    steps([])
    config({})
    setSource(f || (next === 'Units' ? 'm' : ''))
    target(t || (next === 'Units' ? 'ft' : ''))
  }
  useEffect(() => {
    if (preset) {
      reset(modeFor(preset.from), preset.from, preset.to)
      document.getElementById('workbench')?.scrollIntoView({ block: 'center' })
    }
  }, [preset])
  useEffect(() => {
    clean()
  }, [quality])
  async function add(list: FileList) {
    if (!list.length || controller.current) return
    const token = ++readToken.current
    try {
      const items = await Promise.all(Array.from(list, detectFile))
      if (token !== readToken.current) return
      clean()
      setMode('Files')
      setValue('')
      steps([])
      if (mode !== 'Files') {
        setSource('')
        config({})
      }
      const combined = mode === 'Files' ? [...files, ...items] : items
      setFiles(combined)
      if (to && !graph.route((mode === 'Files' && source) || combined[0].format, to).length) target('')
    } catch (e) {
      warn(String(e))
    }
  }
  function select(id: string) {
    clean()
    open('')
    if (dialog === 'step') {
      steps([...via, id])
      return
    }
    steps([])
    config({})
    if (dialog === 'from') {
      if (mode === 'Text' && id === 'url') setMode('URL')
      setSource(id)
      if (to && (id || auto) && !graph.route(id || auto || '', to).length) target('')
    } else target(id)
  }
  const canSwap = !!(
    from &&
    to &&
    graph.nodes.get(to)?.input &&
    graph.route(to, from).length &&
    !files.length &&
    !busy
  )
  async function swap() {
    const v = result && graph.nodes.get(to)?.text ? await result.blob.text() : value
    reset(modeFor(to), to, from)
    setValue(v)
  }
  async function run(e: FormEvent) {
    e.preventDefault()
    if (controller.current || dialog) return
    if (mode === 'Files' && !files.length) {
      input.current?.click()
      return
    }
    if (mode !== 'Files' && !value.trim()) {
      warn('Enter a value to convert.')
      return
    }
    if (!to) {
      open('to')
      return
    }
    if (to === 'merge' && files.length < 2) {
      warn('Add at least two PDFs to merge.')
      return
    }
    if (to === 'extract' && files.length !== 1) {
      warn('Extract one archive at a time.')
      return
    }
    if (!path.length || !targets.some((n) => n.id === to)) {
      warn('Choose an output compatible with every input.')
      return
    }
    const list =
      mode === 'Files'
        ? files.map((a) => (source ? { ...a, format: source } : a))
        : [
            file(
              'titanium.' + graph.nodes.get(from)!.extension,
              from,
              new Blob([new TextEncoder().encode(value)]),
            ),
          ]
    const abort = new AbortController()
    controller.current = abort
    clean()
    const total = list.reduce((n, f) => n + f.blob.size, 0)
    try {
      const final = instant
        ? await local.run(list[0], local.route(from, to), { ...options, signal: abort.signal }, (s) => {
            if (!abort.signal.aborted) status({ ...s, phase: 'local' })
          })
        : await convert(list, to, via, { quality, ...options }, abort.signal, (s, label, chain) => {
            status(s)
            stage(label)
            if (chain) showPath(chain)
          })
      abort.signal.throwIfAborted()
      const length = final.entries?.reduce((n, e) => n + (e.length ?? e.blob.size), 0) ?? final.blob.size
      stage('')
      showPath(undefined)
      output(final)
      status({
        input: total,
        index: path.length - 1,
        step: 1,
        status: 'done',
        phase: instant ? 'local' : 'ready',
        progress: 1,
        output: length,
      })
      record({ from, to, size: length, when: Date.now() })
    } catch (err) {
      if (!abort.signal.aborted) {
        warn(err instanceof Error ? err.message : String(err))
        status((s) => s && { ...s, status: 'error' })
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null
        status((s) => (s ? { ...s } : s))
      }
    }
  }
  const sourceList = sources.filter((n) =>
    mode === 'Units'
      ? n.group
      : mode === 'Files'
        ? !n.group
        : mode === 'URL'
          ? n.id === 'url'
          : !n.group && n.text,
  )
  const last = via.at(-1) ?? from
  const intermediates = useMemo(
    () =>
      !from || !to || mode === 'Units'
        ? []
        : formats.filter(
            (n) =>
              n.input &&
              n.id !== from &&
              n.id !== to &&
              !via.includes(n.id) &&
              !['zip', 'tar.gz', 'file'].includes(n.id) &&
              graph.route(last, n.id).length &&
              graph.route(n.id, to).length,
          ),
    [last, from, to, via, mode],
  )
  const pick = () => (
    <input
      hidden
      type="file"
      multiple
      ref={input}
      onChange={(e) => {
        if (e.target.files) void add(e.target.files)
        e.target.value = ''
      }}
    />
  )
  return (
    <form
      id="workbench"
      className="steel"
      onSubmit={run}
      onDragOver={(e) => {
        e.preventDefault()
        if (!busy) hover(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) hover(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        hover(false)
        void add(e.dataTransfer.files)
      }}
    >
      <div className="tabs">
        {(Object.keys(modes) as Mode[]).map((key) => {
          const Icon = modes[key]
          return (
            <button
              key={key}
              type="button"
              disabled={busy}
              onClick={() => {
                if (key !== mode) reset(key)
              }}
              data-active={key === mode}
            >
              <Icon size={17} />
              {key}
            </button>
          )
        })}
        <button
          type="button"
          className="reset"
          aria-label={busy ? 'Cancel' : 'Reset'}
          onClick={() => reset(mode)}
        >
          <RotateCcw size={15} />
          <span>{busy ? 'Cancel' : 'Reset'}</span>
        </button>
      </div>
      <div className="work-body">
        <fieldset disabled={busy}>
          {pick()}
          {mode === 'Files' && !files.length ? (
            <motion.button
              type="button"
              className="drop"
              data-drag={drag}
              animate={{ scale: drag ? 1.012 : 1 }}
              whileTap={{ scale: 0.994 }}
              transition={{ type: 'spring', stiffness: 330, damping: 20 }}
              onClick={() => input.current?.click()}
            >
              <span className="upload">
                <Upload size={28} />
              </span>
              <strong>
                Drop files here or <span>browse files</span>
              </strong>
              <small>Up to 20 files · {size(maxUpload)} per batch</small>
            </motion.button>
          ) : mode === 'Files' ? (
            <div className="file-list" data-drag={drag}>
              {files.map((a, i) => (
                <div key={i} className="row">
                  <File size={17} />
                  <span className="truncate mr-auto">{a.name}</span>
                  <code>{title(source || a.format)}</code>
                  <small>{size(a.blob.size)}</small>
                  <button
                    type="button"
                    aria-label={'Remove ' + a.name}
                    onClick={() => {
                      clean()
                      steps([])
                      setFiles(files.filter((_, j) => j !== i))
                    }}
                  >
                    <X size={17} />
                  </button>
                </div>
              ))}
              <button type="button" className="secondary" onClick={() => input.current?.click()}>
                <Plus size={16} />
                Add files
              </button>
            </div>
          ) : (
            <div className="editor">
              <textarea
                aria-label={mode + ' input'}
                spellCheck={false}
                placeholder={
                  mode === 'URL'
                    ? 'https://example.com'
                    : mode === 'Text'
                      ? 'Type or paste text, code or data…'
                      : samples[from] || 'Enter a value in ' + title(from)
                }
                value={value}
                onChange={(e) => {
                  clean()
                  if (via.length) steps([])
                  setValue(e.target.value)
                }}
              />
              <div className="micro muted flex gap-2 items-center">
                <LockKeyhole size={13} />
                {mode === 'Units'
                  ? graph.nodes.get(from)?.group
                  : path.some((e) => e.from === 'url' && e.to === 'html')
                    ? 'Public link · Server fetch'
                    : instant
                      ? 'Browser processing'
                      : 'Server processing'}
              </div>
            </div>
          )}
          <div className="controls">
            <button
              type="button"
              className="format"
              aria-label="Input format"
              disabled={mode === 'URL'}
              onClick={() => open('from')}
            >
              <span className="micro">From</span>
              <b>
                {!from && <ScanLine size={17} />}
                {mixed ? 'Mixed' : title(from) || 'Auto-detect'}
              </b>
              <ChevronDown size={16} />
            </button>
            <button
              type="button"
              className="swap"
              aria-label="Swap formats"
              onClick={swap}
              disabled={!canSwap}
            >
              <ArrowRightLeft size={18} />
            </button>
            <button
              type="button"
              className="format"
              aria-label="Output format"
              onClick={() => open('to')}
            >
              <span className="micro">To</span>
              <b>{title(to) || 'Select format'}</b>
              <ChevronDown size={16} />
            </button>
            <motion.button type="submit" className="primary convert" whileTap={{ scale: 0.97 }}>
              {busy ? (
                <>
                  <LoaderCircle className="animate-spin" size={20} />
                  Converting
                </>
              ) : (
                <>
                  Convert
                  <ArrowRight size={20} />
                </>
              )}
            </motion.button>
          </div>
          {path.length > 0 && (
            <div className="location">
              {instant ? <LockKeyhole size={14} /> : <Server size={14} />}
              {instant
                ? 'Runs on this device'
                : 'Server processing · Results expire after ' +
                  (ttlSeconds % 60 === 0 ? ttlSeconds / 60 + ' min' : ttlSeconds + ' s')}
            </div>
          )}
          <Options
            path={path}
            options={{ quality, ...options }}
            change={(o) => {
              clean()
              config(o)
            }}
          />
        </fieldset>
        <PipelineVisualizer
          path={activePath ?? path}
          state={state}
          error={error}
          result={result}
          batch={batch}
          add={
            !busy &&
            !mixed &&
            mode !== 'Units' &&
            intermediates.length &&
            via.length < 4 &&
            !['merge', 'split', 'rotate', 'zip', 'tar.gz', 'extract'].includes(to)
              ? () => open('step')
              : undefined
          }
          clear={
            !busy && via.length
              ? () => {
                  steps([])
                  clean()
                }
              : undefined
          }
        />
      </div>
      {dialog && (
        <FormatPicker
          name={
            dialog === 'from'
              ? 'Input format'
              : dialog === 'to'
                ? 'Output format'
                : 'Add intermediate format'
          }
          items={dialog === 'from' ? sourceList : dialog === 'to' ? targets : intermediates}
          current={dialog === 'from' ? source : to}
          auto={dialog === 'from' && mode !== 'Units'}
          onSelect={select}
          close={() => open('')}
        />
      )}
    </form>
  )
}
