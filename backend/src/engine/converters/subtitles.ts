import { check, pretty, read, type Registry } from '../types.js'
interface Cue {
  start: number
  end: number
  text: string
}
function parseTime(value: string) {
  const m = value.match(/^(?:(\d+):)?(\d+):(\d\d)(?:[.,](\d{1,3}))?$/)
  check(m && +m[3] < 60 && (!m[1] || +m[2] < 60), 'Invalid timestamp ' + value)
  return ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + Number((m[4] || '').padEnd(3, '0'))
}
const pad = (v: number, n = 2) => String(v).padStart(n, '0')
function stamp(ms: number, f: string) {
  const m = Math.floor(ms / 60000)
  const prefix = f === 'lrc' ? pad(m) : pad(Math.floor(m / 60)) + ':' + pad(m % 60)
  return prefix + ':' + pad(Math.floor(ms / 1000) % 60) + (f === 'srt' ? ',' : '.') + pad(ms % 1000, 3)
}
function parse(s: string, f: string): Cue[] {
  s = s.replaceAll('\r', '').trim()
  if (f === 'json') {
    const list = JSON.parse(s)
    check(Array.isArray(list), 'Expected an array of {start, end, text} in milliseconds.')
    return list.map((c) => ({
      start: typeof c.start === 'string' ? parseTime(c.start) : c.start,
      end: typeof c.end === 'string' ? parseTime(c.end) : c.end,
      text: c.text,
    }))
  }
  if (f === 'txt')
    return s.split(/\n+/).map((text, i) => ({ start: i * 3000, end: (i + 1) * 3000, text }))
  if (f === 'lrc') {
    const shift = Number(s.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0)
    const lines = s
      .split('\n')
      .flatMap((line) =>
        [...line.matchAll(/\[([\d:.,]+)\]/g)].map((m) => ({
          start: parseTime(m[1]) + shift,
          text: line.replace(/^(\[[^\]]+\])+/, '').trim(),
        })),
      )
      .sort((a, b) => a.start - b.start)
    let next = 0
    const cues: Cue[] = []
    for (let i = lines.length - 1; i >= 0; i--) {
      const c = lines[i]
      if (lines[i + 1]?.start !== c.start) next = lines[i + 1]?.start ?? c.start + 3000
      cues.push({ ...c, end: next })
    }
    return cues.reverse()
  }
  return s
    .replace(/^WEBVTT[^\n]*\n?/, '')
    .trim()
    .split(/\n\s*\n+/)
    .filter((b) => !/^(NOTE|STYLE|REGION)\b/.test(b))
    .map((b) => {
      const lines = b.split('\n'),
        i = lines.findIndex((l) => l.includes('-->'))
      const m = lines[i]?.match(/^(\S+)\s*-->\s*(\S+)/)
      check(m, 'Missing subtitle time range.')
      return { start: parseTime(m[1]), end: parseTime(m[2]), text: lines.slice(i + 1).join('\n') }
    })
}
export function subtitles({ node, edge }: Registry) {
  const formats = ['srt', 'vtt', 'lrc']
  for (const f of formats) node(f, 'subtitles')
  for (const f of [...formats, 'txt', 'json'])
    for (const to of [...formats, 'txt', 'json']) {
      if (!formats.includes(f) && !formats.includes(to)) continue
      edge(
        f,
        to,
        'Timecode',
        async (a, o) => {
          const cues = parse(await read(a), f)
          check(cues.length, 'No timed cues found.')
          const shift = Math.round(o.offset || 0)
          for (const [i, c] of cues.entries()) {
            check(
              Number.isSafeInteger(c.start) &&
                Number.isSafeInteger(c.end) &&
                c.start >= 0 &&
                c.end > c.start &&
                typeof c.text === 'string',
              'Invalid cue ' + (i + 1),
            )
            c.start = Math.max(0, c.start + shift)
            c.end = Math.max(c.start + 1, c.end + shift)
          }
          if (to === 'json') return pretty(cues)
          if (to === 'txt') return cues.map((c) => c.text).join('\n')
          if (to === 'lrc')
            return cues
              .map((c) => '[' + stamp(c.start, to) + ']' + c.text.replaceAll('\n', ' '))
              .join('\n')
          return (
            (to === 'vtt' ? 'WEBVTT\n\n' : '') +
            cues
              .map(
                (c, i) =>
                  (to === 'srt' ? i + 1 + '\n' : '') +
                  stamp(c.start, to) +
                  ' --> ' +
                  stamp(c.end, to) +
                  '\n' +
                  c.text,
              )
              .join('\n\n') +
            '\n'
          )
        },
        2,
        formats.includes(to) ? 'terminal' : 'direct',
      )
    }
}
