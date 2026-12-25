import { read, check, pretty, bytes, type Registry } from '../types.js'
import { escapeXML } from './web.js'

export async function rows(s: string) {
  const Papa = (await import('papaparse')).default
  const result = Papa.parse<Record<string, string>>(s, { header: true, skipEmptyLines: 'greedy' })
  const error = result.errors.find((e) => e.code !== 'UndetectableDelimiter')
  check(!error, error?.message || 'Invalid CSV')
  return result.data
}
export async function csv(data: unknown) {
  const Papa = (await import('papaparse')).default
  const records = (Array.isArray(data) ? data : [data]).map((r) => {
    if (!r || typeof r !== 'object') return { value: r }
    return Object.fromEntries(
      Object.entries(r).map(([k, v]) => [
        k,
        v !== null && typeof v === 'object' ? JSON.stringify(v) : v,
      ]),
    )
  })
  return Papa.unparse(records, {
    columns: [...new Set(records.flatMap((r) => Object.keys(r)))],
    escapeFormulae: true,
  })
}
export async function xml(s: string) {
  const { JSDOM } = await import('jsdom')
  check(!/<!DOCTYPE/i.test(s), 'XML document types are disabled.')
  check(s.length <= 8_000_000, 'XML exceeds the parser limit.')
  const doc = new JSDOM(s, { contentType: 'application/xml' }).window.document
  check(!doc.querySelector('parsererror'), 'Invalid XML.')
  return doc
}
function xmlValue(el: Element): unknown {
  const result: Record<string, unknown> = Object.create(null)
  for (const a of el.attributes) result['@' + a.name] = a.value
  for (const c of el.children) {
    const k = c.tagName,
      v = xmlValue(c)
    result[k] = k in result ? [...(Array.isArray(result[k]) ? result[k] : [result[k]]), v] : v
  }
  const text = [...el.childNodes]
    .filter((n) => [3, 4].includes(n.nodeType))
    .map((n) => n.textContent)
    .join('')
  if (!Object.keys(result).length) return text
  if (text.trim()) result['#text'] = text
  return result
}
function tag(key: string, value: unknown): string {
  if (Array.isArray(value)) return value.map((v) => tag(key, v)).join('')
  const valid = /^[a-zA-Z_][\w.:-]*$/.test(key)
  const name = valid ? key : 'item'
  let attrs = valid ? '' : ' key="' + escapeXML(key) + '"',
    body = ''
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (/^@[a-zA-Z_][\w.:-]*$/.test(k)) attrs += ' ' + k.slice(1) + '="' + escapeXML(String(v)) + '"'
      else body += k === '#text' ? escapeXML(String(v)) : tag(k, v)
    }
  } else body = escapeXML(String(value ?? ''))
  return '<' + name + attrs + '>' + body + '</' + name + '>'
}
export function data({ node, edge }: Registry) {
  for (const f of ['csv', 'json', 'xlsx', 'yaml', 'xml']) node(f, 'data', undefined, f, f !== 'xlsx')
  edge('txt', 'json', 'JSON', async (a) => pretty((await read(a)).split(/\r?\n/)), 2, 'terminal')
  edge(
    'json',
    'txt',
    'JSON',
    async (a) => {
      const value = JSON.parse(await read(a))
      if (Array.isArray(value))
        return value.map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n')
      return typeof value === 'string' ? value : pretty(value)
    },
    2,
    'terminal',
  )
  edge('csv', 'json', 'Papa Parse', async (a) => pretty(await rows(await read(a))))
  edge('json', 'csv', 'Papa Parse', async (a) => csv(JSON.parse(await read(a))))
  edge('xlsx', 'csv', 'SheetJS', async (a, o) => {
    const x = await import('xlsx')
    const book = x.read(await bytes(a), { type: 'array', sheetRows: 1000000 })
    const sheet = book.Sheets[book.SheetNames[(o.sheet || 1) - 1]]
    check(sheet, 'Sheet number is out of range.')
    return x.utils.sheet_to_csv(sheet)
  })
  edge(
    'csv',
    'xlsx',
    'SheetJS',
    async (a) => {
      const x = await import('xlsx')
      const book = x.read(await read(a), { type: 'string', raw: true, cellFormula: false })
      return new Blob([x.write(book, { bookType: 'xlsx', type: 'array' })])
    },
    1,
    'terminal',
  )
  edge('yaml', 'json', 'js-yaml', async (a) => {
    const y = await import('js-yaml')
    const obj = y.load(await read(a), { schema: y.JSON_SCHEMA })
    check(obj !== undefined, 'Empty YAML.')
    const seen = new WeakSet<object>()
    return JSON.stringify(
      obj,
      (_, value) => {
        if (value && typeof value === 'object') {
          check(!seen.has(value), 'Repeated YAML object aliases cannot be represented safely.')
          seen.add(value)
        }
        return value
      },
      2,
    )
  })
  edge('json', 'yaml', 'js-yaml', async (a) => (await import('js-yaml')).dump(JSON.parse(await read(a))))
  edge('xml', 'json', 'DOMParser', async (a) => {
    const root = (await xml(await read(a))).documentElement
    return pretty({ [root.tagName]: xmlValue(root) })
  })
  edge('json', 'xml', 'TypeScript', async (a) => {
    const v = JSON.parse(await read(a))
    const keys = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v) : []
    const output =
      keys.length === 1 && !Array.isArray(v[keys[0]])
        ? tag(keys[0], v[keys[0]])
        : tag('root', Array.isArray(v) ? { item: v } : v)
    await xml(output)
    return output
  })
}
