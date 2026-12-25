import { ShieldCheck, Settings2, History, X } from 'lucide-react'
import { useState, useRef, useEffect, type ReactNode } from 'react'
import { size } from '../engine/types'
import { title } from '../engine/converters'

export function Logo() {
  return (
    <svg width="37" height="31" viewBox="0 0 39 31" aria-hidden="true">
      <defs>
        <linearGradient id="logo" x2=".25" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".58" stopColor="#c9cfd8" />
          <stop offset="1" stopColor="#808996" />
        </linearGradient>
      </defs>
      <path fill="url(#logo)" d="M6 2H39L35 9H2ZM11 12H19L9 29H1ZM22 12H30L20 29H12Z" />
    </svg>
  )
}
export function Dialog({
  name,
  close,
  children,
}: {
  name: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={name}
      className="steel"
      onCancel={close}
      onClick={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <div className="dialog-content">
        <div className="flex items-center justify-between mb-5">
          <h2>{name}</h2>
          <button type="button" className="icon" aria-label="Close" onClick={close}>
            <X size={19} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export interface Recent {
  from: string
  to: string
  size: number
  when: number
}
export interface Settings {
  motion: boolean
  history: boolean
  quality: number
}
interface Props {
  recent: Recent[]
  clear: () => void
  settings: Settings
  change: (value: Settings) => void
}
export function Navbar({ recent, clear, settings, change }: Props) {
  const [modal, set] = useState('')
  const [matrix, show] = useState(false)
  useEffect(() => {
    const update = () =>
      show(
        (document.getElementById('matrix')?.getBoundingClientRect().top ?? 999) <
          window.innerHeight * 0.45,
      )
    window.addEventListener('scroll', update)
    return () => window.removeEventListener('scroll', update)
  }, [])
  return (
    <header>
      <div className="shell nav">
        <a href="#top" className="brand">
          <Logo />
          TITANIUM
        </a>
        <nav>
          <a href="#top" data-active={!matrix}>
            Workbench
          </a>
          <a href="#matrix" data-active={matrix}>
            Conversion Matrix
          </a>
          <button type="button" onClick={() => set('History')}>
            <History size={16} />
            History
          </button>
        </nav>
        <div className="flex items-center gap-5">
          <span className="privacy">
            <ShieldCheck size={17} />
            100% LOCAL <span>•</span> ZERO UPLOADS
          </span>
          <button
            type="button"
            className="icon small-history"
            aria-label="History"
            onClick={() => set('History')}
          >
            <History size={19} />
          </button>
          <button type="button" className="icon" aria-label="Settings" onClick={() => set('Settings')}>
            <Settings2 size={19} />
          </button>
        </div>
      </div>
      {modal && (
        <Dialog name={modal} close={() => set('')}>
          {modal === 'History' ? (
            <>
              <p className="muted">Recent conversions in this tab. No file contents are stored.</p>
              {recent.length ? (
                <>
                  {recent.map((r, i) => (
                    <div key={i} className="row">
                      <b>
                        {title(r.from)} → {title(r.to)}
                      </b>
                      <span className="mono">
                        {size(r.size)} · {new Date(r.when).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                  <button type="button" className="secondary mt-5" onClick={clear}>
                    Clear history
                  </button>
                </>
              ) : (
                <div className="empty">No conversions this session.</div>
              )}
            </>
          ) : (
            <>
              <label className="row">
                Interface animations
                <input
                  type="checkbox"
                  checked={settings.motion}
                  onChange={() => change({ ...settings, motion: !settings.motion })}
                />
              </label>
              <label className="row">
                Keep history in this tab
                <input
                  type="checkbox"
                  checked={settings.history}
                  onChange={() => {
                    if (settings.history) clear()
                    change({ ...settings, history: !settings.history })
                  }}
                />
              </label>
              <label className="row">
                Default image quality · {settings.quality}%
                <input
                  type="range"
                  min="1"
                  max="100"
                  value={settings.quality}
                  onChange={(e) => change({ ...settings, quality: +e.target.value })}
                />
              </label>
              <p className="muted mt-4">
                Local Browser Mode is always on. All file processing runs in this tab. Large codecs load
                on demand from this site.
              </p>
            </>
          )}
        </Dialog>
      )}
    </header>
  )
}
