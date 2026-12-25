import { check, type Asset, type Options, type Registry } from '../types'

export const rasters = ['png', 'jpg', 'webp', 'avif', 'bmp', 'ico']
export function canvas(w: number, h: number) {
  check(
    w > 0 && h > 0 && w * h <= 40_000_000 && Math.max(w, h) <= 16384,
    'Choose dimensions below 16,384 px and 40 megapixels.',
  )
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  check(ctx, 'Canvas unavailable.')
  return ctx
}
export async function draw(a: Asset, o: Options = {}, max = 16384, white = false) {
  const img = new Image()
  const type =
    a.format === 'svg'
      ? 'image/svg+xml'
      : a.format === 'ico'
        ? 'image/x-icon'
        : 'image/' + (a.format === 'jpg' ? 'jpeg' : a.format)
  const url = URL.createObjectURL(a.blob.slice(0, a.blob.size, type))
  try {
    img.src = url
    await img.decode()
    const ratio = img.naturalWidth / img.naturalHeight
    const width = o.width || (o.height ? o.height * ratio : img.naturalWidth)
    const height = o.height || width / ratio
    const scale = Math.min(1, max / Math.max(width, height))
    const ctx = canvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
    const { width: w, height: h } = ctx.canvas
    if (white) {
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, w, h)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, w, h)
    return ctx
  } finally {
    URL.revokeObjectURL(url)
  }
}
function bmp({ data, width: w, height: h }: ImageData) {
  const stride = (w * 3 + 3) & ~3
  const arr = new Uint8Array(54 + h * stride),
    v = new DataView(arr.buffer)
  arr.set([66, 77])
  for (const [offset, value] of [
    [2, arr.length],
    [10, 54],
    [14, 40],
    [18, w],
    [22, h],
    [34, h * stride],
  ])
    v.setUint32(offset, value, true)
  v.setUint16(26, 1, true)
  v.setUint16(28, 24, true)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4,
        i = 54 + (h - 1 - y) * stride + 3 * x
      arr[i] = data[p + 2]
      arr[i + 1] = data[p + 1]
      arr[i + 2] = data[p]
    }
  return new Blob([arr], { type: 'image/bmp' })
}
export async function encode(
  ctx: CanvasRenderingContext2D,
  format: string,
  quality = 90,
): Promise<Blob> {
  const { width: w, height: h } = ctx.canvas
  if (format === 'bmp') return bmp(ctx.getImageData(0, 0, w, h))
  if (format === 'ico') {
    const png = await encode(ctx, 'png')
    const head = new Uint8Array(22)
    head.set([0, 0, 1, 0, 1, 0, w, h, 0, 0, 1, 0, 32, 0])
    const view = new DataView(head.buffer)
    view.setUint32(14, png.size, true)
    view.setUint32(18, 22, true)
    return new Blob([head, png], { type: 'image/x-icon' })
  }
  if (format === 'avif') {
    const { default: avif } = await import('@jsquash/avif/encode.js')
    return new Blob([await avif(ctx.getImageData(0, 0, w, h), { quality, speed: 7 })], {
      type: 'image/avif',
    })
  }
  const mime = format === 'jpg' ? 'image/jpeg' : 'image/' + format
  return new Promise((resolve, reject) =>
    ctx.canvas.toBlob(
      (b) => (b?.type === mime ? resolve(b) : reject(new Error('This browser cannot encode ' + format))),
      mime,
      quality / 100,
    ),
  )
}
export function images({ node, edge }: Registry) {
  node('ascii', 'images', 'ASCII art', 'txt', true, false)
  for (const f of rasters) {
    node(f, 'images', undefined, f, false)
    for (const to of rasters)
      edge(
        f,
        to,
        to === 'avif' ? 'libavif' : 'Canvas',
        async (a, o) =>
          encode(
            await draw(a, o, to === 'ico' ? 256 : 16384, ['bmp', 'jpg'].includes(to)),
            to,
            o.quality,
          ),
        2,
        'terminal',
      )
    edge(
      f,
      'ascii',
      'Canvas',
      async (a) => {
        const c = await draw(a, { width: 96 }, 256, true)
        const { width: w, height: h } = c.canvas,
          d = c.getImageData(0, 0, w, h).data
        let result = ''
        for (let y = 0; y < h; y += 2) {
          for (let x = 0; x < w; x++) {
            const i = (y * w + x) * 4
            result += '@%#*+=-:. '[
              Math.floor((d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 25.6)
            ]
          }
          result += '\n'
        }
        return result
      },
      1,
      'terminal',
    )
  }
}
