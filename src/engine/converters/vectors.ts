import { draw, encode } from './images'
import { check, pretty, type Registry } from '../types'

export function vectors({ node, edge }: Registry) {
  node('svg', 'vectors', 'SVG')
  for (const f of ['png', 'jpg', 'webp'])
    edge(
      'svg',
      f,
      'Canvas',
      async (a, o) => encode(await draw(a, o, 16384, f === 'jpg'), f, o.quality),
      2,
    )
  for (const f of ['hex', 'rgb', 'json']) {
    const id = 'palette-' + f
    node(id, 'vectors', f.toUpperCase() + ' palette', f === 'json' ? 'json' : 'txt', true, false)
    for (const src of ['png', 'jpg'])
      edge(
        src,
        id,
        'Canvas',
        async (a) => {
          const ctx = await draw(a, {}, 192),
            { width, height } = ctx.canvas
          const d = ctx.getImageData(0, 0, width, height).data
          const colors = new Map<number, number[]>()
          for (let i = 0; i < d.length; i += 4) {
            if (d[i + 3] < 100) continue
            const k = (d[i] >> 5) * 64 + (d[i + 1] >> 5) * 8 + (d[i + 2] >> 5)
            const bin = colors.get(k) ?? [0, 0, 0, 0]
            for (let j = 0; j < 3; j++) bin[j] += d[i + j]
            bin[3]++
            colors.set(k, bin)
          }
          check(colors.size, 'No visible colors found.')
          const palette = [...colors.values()]
            .sort((a, b) => b[3] - a[3])
            .slice(0, 8)
            .map((bin) => {
              const rgb = bin.slice(0, 3).map((v) => Math.round(v / bin[3]))
              return { rgb, hex: '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('') }
            })
          return f === 'json'
            ? pretty(palette)
            : palette.map((c) => (f === 'hex' ? c.hex : 'rgb(' + c.rgb.join(', ') + ')')).join('\n')
        },
        1,
        'terminal',
      )
  }
}
