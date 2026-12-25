import { useState } from 'react'
import { Search, Check, ScanLine } from 'lucide-react'
import { motion } from 'framer-motion'
import { categories, type FormatNode } from '../engine/types'
import { Dialog } from './Navbar'
import { groups, icons } from './MatrixExplorer'

interface Props {
  name: string
  items: FormatNode[]
  current: string
  auto?: boolean
  onSelect: (id: string) => void
  close: () => void
}
export function FormatPicker({ name, items, current, auto, onSelect, close }: Props) {
  const [q, set] = useState('')
  const visible = items.filter((n) =>
    [n.id, n.title, n.group, categories[n.category], n.extension]
      .join(' ')
      .toLowerCase()
      .includes(q.toLowerCase().trim()),
  )
  const sections = [
    ...new Set(
      groups.flatMap((c) =>
        visible.filter((n) => n.category === c).map((n) => n.group || categories[c]),
      ),
    ),
  ]
  return (
    <Dialog name={name} close={close}>
      <label className="search">
        <Search size={16} />
        <input
          autoFocus
          type="search"
          placeholder="Search formats or categories..."
          value={q}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className="scroll-list">
        {auto && !q && (
          <button type="button" className="row" onClick={() => onSelect('')}>
            <span className="inline-flex gap-2 items-center">
              <ScanLine size={16} />
              Auto-detect
            </span>
            {!current && <Check size={15} />}
          </button>
        )}
        {sections.map((section) => {
          const entries = visible.filter((n) => (n.group || categories[n.category]) === section),
            Icon = icons[entries[0].category]
          return (
            <div key={section}>
              <div className="micro group-heading">
                <Icon size={16} />
                {section}
              </div>
              <div className="chips">
                {entries.map((n) => (
                  <motion.button
                    type="button"
                    key={n.id}
                    whileTap={{ scale: 0.95 }}
                    transition={{ type: 'spring', stiffness: 500 }}
                    data-active={current === n.id}
                    onClick={() => onSelect(n.id)}
                  >
                    {n.title}
                  </motion.button>
                ))}
              </div>
            </div>
          )
        })}
        {!visible.length && <p className="empty">No compatible formats found.</p>}
      </div>
    </Dialog>
  )
}
