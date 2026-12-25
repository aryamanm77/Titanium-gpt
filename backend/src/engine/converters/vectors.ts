import { check, pretty, type Registry } from '../types.js'
import { pixels, raster } from './images.js'
export function vectors({ node, edge }: Registry) {
  node('svg', 'vectors')
  for (const f of ['png', 'jpg', 'webp']) edge('svg', f, 'Sharp', (a, o) => raster(a, f, o), 2)
  for (const format of ['hex', 'rgb', 'json']) {
    const id = 'palette-' + format
    node(
      id,
      'vectors',
      format.toUpperCase() + ' palette',
      format === 'json' ? 'json' : 'txt',
      true,
      false,
    )
    for (const f of ['png', 'jpg'])
      edge(
        f,
        id,
        'Sharp',
        async (a) => {
          const data = await (await pixels(a))
            .resize(192, 192, { fit: 'inside' })
            .toColourspace('srgb')
            .ensureAlpha()
            .raw()
            .toBuffer()
          const bins = new Map<number, number[]>()
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] < 100) continue
            const k = (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5)
            const bin = bins.get(k) ?? [0, 0, 0, 0]
            for (let j = 0; j < 3; j++) bin[j] += data[i + j]
            bin[3]++
            bins.set(k, bin)
          }
          check(bins.size, 'No visible colors found.')
          const palette = [...bins.values()]
            .sort((a, b) => b[3] - a[3])
            .slice(0, 8)
            .map((bin) => {
              const rgb = bin.slice(0, 3).map((v) => Math.round(v / bin[3]))
              return { rgb, hex: '#' + Buffer.from(rgb).toString('hex') }
            })
          return format === 'json'
            ? pretty(palette)
            : palette.map((c) => (format === 'hex' ? c.hex : 'rgb(' + c.rgb.join(', ') + ')')).join('\n')
        },
        1,
        'terminal',
      )
  }
}
