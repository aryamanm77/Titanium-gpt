import { check, read, type Registry } from '../types.js'

const dimensions: Record<string, Record<string, number>> = {
  Length: {
    mm: 0.001,
    cm: 0.01,
    m: 1,
    km: 1000,
    in: 0.0254,
    ft: 0.3048,
    yd: 0.9144,
    mi: 1609.344,
    nmi: 1852,
  },
  Mass: { mg: 0.000001, g: 0.001, kg: 1, t: 1000, lb: 0.45359237, oz: 0.028349523125 },
  Volume: {
    mL: 0.001,
    L: 1,
    'm³': 1000,
    'US gal': 3.785411784,
    'US fl oz': 0.0295735295625,
    'US cup': 0.2365882365,
  },
  Temperature: { '°C': 1, '°F': 5 / 9, K: 1 },
  Speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, kn: 1852 / 3600 },
  Energy: { J: 1, kJ: 1000, Wh: 3600, kWh: 3600000, cal: 4.184, kcal: 4184 },
  Pressure: { Pa: 1, kPa: 1000, MPa: 1e6, bar: 100000, psi: 6894.757293168, atm: 101325 },
  Storage: {
    bits: 0.125,
    bytes: 1,
    KB: 1e3,
    MB: 1e6,
    GB: 1e9,
    TB: 1e12,
    KiB: 1024,
    MiB: 1024 ** 2,
    GiB: 1024 ** 3,
    TiB: 1024 ** 4,
  },
  'Data rate': { Mbps: 1, 'MB/s': 8, Gbps: 1000, kbps: 0.001 },
  Typography: { px: 1, rem: 16, em: 16 },
}
const zero: Record<string, number> = { '°F': 32, K: 273.15 }
function number(n: number) {
  check(Number.isFinite(n), 'Enter a finite numeric value.')
  return String(+n.toPrecision(13))
}
function color(value: string, from: string, to: string) {
  let channels: number[]
  if (from === 'hex-color') {
    let s = value.replace(/^#/, '')
    if (s.length === 3) s = [...s].map((c) => c + c).join('')
    check(/^[0-9a-f]{6}$/i.test(s), 'Expected #RRGGBB.')
    channels = s.match(/../g)!.map((c) => parseInt(c, 16) / 255)
  } else {
    const nums = value
      .replace(/^(rgb|hsl|cmyk)\(/i, '')
      .replace(/[)%°]/g, '')
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    check(
      nums.length === (from === 'cmyk' ? 4 : 3) &&
        nums.every((v, i) => v >= 0 && v <= (from === 'rgb' ? 255 : from === 'hsl' && !i ? 360 : 100)),
      'Check color channels and ranges.',
    )
    const [x, y, z, k] = nums.map((n) => n / 100)
    if (from === 'rgb') channels = nums.map((n) => n / 255)
    else if (from === 'cmyk') channels = [x, y, z].map((n) => (1 - n) * (1 - k))
    else {
      const a = y * Math.min(z, 1 - z)
      channels = [0, 8, 4].map((n) => {
        const t = (n + nums[0] / 30) % 12
        return z - a * Math.max(-1, Math.min(t - 3, 9 - t, 1))
      })
    }
  }
  const [r, g, b] = channels,
    max = Math.max(...channels),
    min = Math.min(...channels),
    d = max - min
  const rgb = channels.map((v) => Math.round(255 * v))
  if (to === 'hex-color')
    return (
      '#' +
      rgb
        .map((n) => n.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    )
  if (to === 'rgb') return 'rgb(' + rgb.join(', ') + ')'
  const pct = (n: number) => +(100 * n).toFixed(3) + '%'
  if (to === 'cmyk')
    return 'cmyk(' + [...channels.map((v) => (max ? 1 - v / max : 0)), 1 - max].map(pct).join(', ') + ')'
  const h =
    d === 0
      ? 0
      : ((max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360
  const l = (max + min) / 2
  return 'hsl(' + [+h.toFixed(3), pct(d ? d / (1 - Math.abs(2 * l - 1)) : 0), pct(l)].join(', ') + ')'
}
function coordinates(value: string, from: string) {
  if (from === 'dd') {
    const values = value.split(/[,\s]+/).map(Number)
    check(values.length === 2, 'Enter latitude, longitude.')
    return values
      .map((n, i) => {
        check(Math.abs(n) <= (i ? 180 : 90), 'Coordinates out of range.')
        const ms = Math.round(Math.abs(n) * 3600000)
        return (
          Math.floor(ms / 3600000) +
          '° ' +
          Math.floor((ms / 60000) % 60) +
          '′ ' +
          (ms % 60000) / 1000 +
          '″ ' +
          (i ? (n < 0 ? 'W' : 'E') : n < 0 ? 'S' : 'N')
        )
      })
      .join(', ')
  }
  const parts = [...value.matchAll(/(\d+)\D+(\d+)\D+([\d.]+)[″"\s]*([NSEW])/gi)]
  check(parts.length === 2, 'Enter DMS with N/S and E/W directions.')
  return parts
    .map(([, d, m, s, dir], i) => {
      const n = +d + +m / 60 + +s / 3600
      check(
        (i ? /[WE]/i : /[NS]/i).test(dir) && +m < 60 && +s < 60 && n <= (i ? 180 : 90),
        'Coordinates out of range.',
      )
      return number(n * (/[SW]/i.test(dir) ? -1 : 1))
    })
    .join(', ')
}
function time(s: string, f: string, to: string) {
  const d = f === 'unix' ? new Date(Number(s) * 1000) : new Date(s)
  check(Number.isFinite(d.getTime()), 'Enter a valid timestamp. Unix time uses seconds.')
  if (to === 'unix') return String(d.getTime() / 1000)
  if (to === 'iso') return d.toISOString()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, -1)
    .replace('T', ' ')
}
export function units({ node, edge }: Registry) {
  for (const [group, scale] of Object.entries(dimensions)) {
    const typography = group === 'Typography'
    for (const f of Object.keys(scale)) {
      node(f, typography ? 'vectors' : 'units', f, 'txt', true, true, group)
      for (const to of Object.keys(scale))
        if (f !== to)
          edge(f, to, 'TypeScript', async (a, o) => {
            const factor = (k: string) => (typography && k !== 'px' ? o.fontSize || 16 : scale[k])
            const v = (await read(a)).trim()
            check(v, 'Enter a number.')
            return number(((Number(v) - (zero[f] || 0)) * factor(f)) / factor(to) + (zero[to] || 0))
          })
    }
  }
  for (const [group, formats, fn] of [
    ['Color', ['hex-color', 'rgb', 'hsl', 'cmyk'], color],
    ['Coordinates', ['dd', 'dms'], coordinates],
    ['Time', ['unix', 'iso', 'local'], time],
  ] as const)
    for (const f of formats) {
      const title =
        (
          {
            'hex-color': 'HEX',
            unix: 'Unix seconds',
            local: 'Local time',
            iso: 'ISO 8601',
            dd: 'Decimal degrees',
          } as Record<string, string>
        )[f] || f.toUpperCase()
      node(f, 'units', title, 'txt', true, true, group)
      for (const to of formats)
        if (f !== to) edge(f, to, 'TypeScript', async (a) => fn((await read(a)).trim(), f, to))
    }
}
