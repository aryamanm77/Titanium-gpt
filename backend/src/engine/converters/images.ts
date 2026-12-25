import sharp from 'sharp'
import { cli, materialize, temp, product } from '../native.js'
import { check, type Registry, type Asset, type Options } from '../types.js'
export const rasters = ['png', 'jpg', 'webp', 'avif', 'bmp', 'ico']
sharp.cache(false)
sharp.concurrency(2)
export async function pixels(a: Asset) {
  let path = await materialize(a, a.format)
  if (a.format === 'bmp' || a.format === 'ico') {
    const png = temp('png')
    await cli('convert', [
      '-limit',
      'width',
      '16384',
      '-limit',
      'height',
      '16384',
      a.format + ':' + path + '[0]',
      'png:' + png,
    ])
    path = png
  }
  const image = sharp(path, { limitInputPixels: 40_000_000, failOn: 'error' })
  const { width, height } = await image.metadata()
  check(width && height && width * height <= 40_000_000, 'Invalid image dimensions.')
  return image.rotate()
}
export async function raster(a: Asset, to: string, o: Options) {
  const image = await pixels(a)
  const { width: w, height: h } = await image.metadata()
  const width = o.width || Math.max(1, Math.round(((o.height || h) * w) / h))
  const height = o.height || Math.max(1, Math.round(((o.width || w) * h) / w))
  check(
    width * height <= 40_000_000 && width <= 16384 && height <= 16384,
    'Resize exceeds the pixel limit.',
  )
  if (to === 'ico')
    image.resize({ width: Math.min(width, 256), height: Math.min(height, 256), fit: 'inside' })
  else if (o.width || o.height) image.resize(o.width, o.height, { fit: 'fill' })
  const dest = temp(to)
  const quality = o.quality || 90
  if (to === 'jpg') await image.flatten({ background: '#fff' }).jpeg({ quality }).toFile(dest)
  else if (to === 'webp') await image.webp({ quality }).toFile(dest)
  else if (to === 'avif') await image.avif({ quality, effort: 4 }).toFile(dest)
  else if (to === 'png') await image.png().toFile(dest)
  else {
    const tmp = temp('png')
    await image.png().toFile(tmp)
    await cli('convert', [
      'png:' + tmp,
      ...(to === 'bmp' ? ['-background', 'white', '-alpha', 'remove', 'bmp3:' + dest] : ['ico:' + dest]),
    ])
  }
  return product(a, to, dest)
}
export function images({ node, edge }: Registry) {
  node('ascii', 'images', 'ASCII art', 'txt', true, false)
  for (const f of rasters) {
    node(f, 'images', undefined, f, false)
    for (const to of rasters)
      edge(
        f,
        to,
        [f, to].some((v) => ['bmp', 'ico'].includes(v)) ? 'Sharp + ImageMagick' : 'Sharp',
        (a, o) => raster(a, to, o),
        2,
        'terminal',
      )
    edge(
      f,
      'ascii',
      'Sharp',
      async (a) => {
        const { data, info } = await (await pixels(a))
          .resize(100, 256, { fit: 'inside' })
          .flatten({ background: 'white' })
          .greyscale()
          .raw()
          .toBuffer({ resolveWithObject: true })
        let s = ''
        for (let y = 0; y < info.height; y += 2) {
          for (let x = 0; x < info.width; x++)
            s += '@%#*+=-:. '[Math.floor(data[y * info.width + x] / 25.6)]
          s += '\n'
        }
        return s
      },
      1,
      'terminal',
    )
  }
}
