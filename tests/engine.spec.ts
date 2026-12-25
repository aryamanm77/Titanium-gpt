import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import type { Asset, Options } from '../src/engine/types'
import JSZip from 'jszip'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('h1')).toBeVisible()
})

test('routing, signatures, documents, structured data and measurement', async ({ page }) => {
  const doc = new JSZip()
  doc.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
  )
  doc.file(
    'word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Titanium</w:t></w:r></w:p></w:body></w:document>',
  )
  const result = await page.evaluate(
    async (docx) => {
      const url = '/src/engine/converters/index.ts'
      const { graph: g }: typeof import('../src/engine/converters') = await import(url)
      const input = (format: string, s: string | Blob) => ({
        format,
        blob: new Blob([s]),
        name: 'test.' + format,
      })
      const run = (a: Asset, to: string, o?: Options) => g.run(a, g.route(a.format, to), o)
      const convert = async (f: string, s: string, t: string, o?: Options) =>
        (await run(input(f, s), t, o)).blob.text()
      const csv = input('csv', 'name,lat,lon\nCity,1,2')
      const xlsx = await run(csv, 'xlsx')
      const table = await run(xlsx, 'json')
      const kml = await run(csv, 'kml')
      const geo = await run(await run(kml, 'gpx'), 'geojson')
      const mesh = await run(input('obj', 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3'), 'stlb')
      const srt = '1\n00:00:01,001 --> 00:00:02,002\nCaption'
      const zip = await run(csv, 'zip', { batch: [csv, mesh] })
      const extracted = await run(zip, 'extract')
      const pdf = await run(input('md', '# Titanium'), 'pdf')
      const merged = await run(pdf, 'merge', { batch: [pdf, pdf] })
      const split = await run({ ...merged, format: 'pdf' }, 'split', { pages: '2' })
      const png = await run({ ...split, format: 'pdf' }, 'png')
      const docText = await run(
        input('docx', new Blob([Uint8Array.from(atob(docx), (c) => c.charCodeAt(0))])),
        'html',
      )
      const coords = await convert('dd', '40, -120', 'dms')
      const paths = [...g.edges.values()].flat()
      for (const e of paths) if (!g.nodes.has(e.from) || !g.nodes.has(e.to)) throw new Error(e.label)
      const encoded = await convert('txt', '🍋', 'base64')
      return {
        steps: g.route('xlsx', 'yaml').map((e) => e.to),
        table: JSON.parse(await table.blob.text())[0].name,
        geo: JSON.parse(await geo.blob.text()).features[0].geometry.coordinates,
        mesh: await (await run(mesh, 'obj')).blob.text(),
        entries: extracted.entries?.length,
        text: await (await run(pdf, 'txt')).blob.text(),
        png: png.blob.type,
        doc: await docText.blob.text(),
        md: await convert('url', 'https://example.org', 'md', { html: '<h1>Local test</h1>' }),
        vtt: await convert('srt', srt, 'vtt', { offset: 500 }),
        color: await convert('hex-color', '#FF0000', 'hsl'),
        temp: await convert('°F', '212', '°C'),
        time: await convert('unix', '0', 'iso'),
        loc: await convert('dms', coords, 'dd'),
        xml: await convert('json', '{"a":"x&y"}', 'xml'),
        yaml: await convert('yaml', 'a: 2', 'json'),
        md5: await convert('txt', 'abc', 'md5'),
        sha: await convert('txt', 'abc', 'sha-256'),
        decoded: await convert('base64', encoded, 'txt'),
        qr: await convert('txt', 'data', 'qr-svg'),
      }
    },
    await doc.generateAsync({ type: 'base64' }),
  )
  expect(result).toMatchObject({
    steps: ['csv', 'json', 'yaml'],
    table: 'City',
    geo: [2, 1],
    entries: 2,
    png: 'image/png',
    color: 'hsl(0, 100%, 50%)',
    temp: '100',
    time: '1970-01-01T00:00:00.000Z',
    loc: '40, -120',
    xml: '<a>x&amp;y</a>',
    decoded: '🍋',
    md5: '900150983cd24fb0d6963f7d28e17f72',
  })
  expect(result.text).toContain('Titanium')
  expect(result.doc).toContain('<p>Titanium</p>')
  expect(result.md).toContain('# Local test')
  expect(result.mesh).toContain('f 1 2 3')
  expect(result.vtt).toContain('00:00:01.501')
  expect(result.sha).toMatch(/^ba7816bf/)
  expect(result.qr).toContain('<svg')
  expect(JSON.parse(result.yaml)).toEqual({ a: 2 })
})

test('raster codecs produce decodable images', async ({ page }) => {
  const values = await page.evaluate(async () => {
    const url = '/src/engine/converters/index.ts'
    const { graph: g }: typeof import('../src/engine/converters') = await import(url)
    const a = {
      name: 'square.svg',
      format: 'svg',
      blob: new Blob([
        '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="red"/></svg>',
      ]),
    }
    const png = await g.run(a, g.route('svg', 'png'))
    const result = []
    for (const f of ['jpg', 'webp', 'bmp', 'ico', 'avif']) {
      const out = await g.run(png, g.route('png', f), { width: 32 })
      const check = await g.run(out, g.route(f, 'png'))
      result.push((await createImageBitmap(check.blob)).width)
    }
    return { result, palette: await (await g.run(png, g.route('png', 'palette-hex'))).blob.text() }
  })
  expect(values).toEqual({ result: [32, 32, 32, 32, 32], palette: '#ff0000' })
})

test('FFmpeg transcodes silent PCM, animation and frames', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const url = '/src/engine/converters/index.ts'
    const { graph: g }: typeof import('../src/engine/converters') = await import(url)
    const run = (a: Asset, to: string) => g.run(a, g.route(a.format, to))
    const bytes = new Uint8Array(44 + 44100)
    const view = new DataView(bytes.buffer)
    bytes.set(new TextEncoder().encode('RIFF    WAVEfmt '))
    bytes.set(new TextEncoder().encode('data'), 36)
    for (const [i, v] of [
      [4, bytes.length - 8],
      [16, 16],
      [20, 65537],
      [24, 44100],
      [28, 88200],
      [32, 1048578],
      [40, 44100],
    ])
      view.setUint32(i, v, true)
    const wav = { name: 'silent.wav', format: 'wav', blob: new Blob([bytes]) }
    const gif = {
      name: 'square.gif',
      format: 'gif',
      blob: new Blob([
        Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='), (c) =>
          c.charCodeAt(0),
        ),
      ]),
    }
    const sizes = []
    for (const format of ['mp3', 'ogg', 'm4a', 'flac']) {
      const encoded = await run(wav, format)
      sizes.push((await run(encoded, 'wav')).blob.size)
    }
    const mp4 = await run(gif, 'mp4')
    const frame = await run(mp4, 'png')
    const webm = await run(mp4, 'webm')
    return { sizes, frame: frame.blob.type, webm: webm.blob.size }
  })
  expect(result.sizes.every((v) => v > 1000)).toBeTruthy()
  expect(result.webm).toBeGreaterThan(100)
  expect(result.frame).toBe('image/png')
})

test('UI file to JSON download, unit swap and local history', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page
    .locator('[type=file]')
    .setInputFiles({ name: 'city.csv', mimeType: 'text/csv', buffer: Buffer.from('city,lat\nSF,37') })
  await expect(button('Input format')).toContainText('CSV')
  await button('Output format').click()
  await button('JSON').click()
  await button('Convert').click()
  await expect(page.locator('pre')).toContainText('SF')
  const download = page.waitForEvent('download')
  await button('Download').click()
  expect((await download).suggestedFilename()).toEqual('city.json')
  await button('Units').click()
  await page.getByLabel('Units input').fill('1')
  await button('Convert').click()
  await expect(page.locator('pre')).toContainText('3.2808')
  await button('Swap formats').click()
  await expect(button('Input format')).toContainText('ft')
  await button('History').click()
  await expect(page.getByRole('dialog')).toContainText('CSV → JSON')
})

test('mobile layout and validation recovery', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.getByRole('button', { name: 'Text', exact: true }).click()
  await page.getByLabel('Text input').fill('not json')
  await page.getByLabel('Input format').click()
  await page.getByRole('button', { name: 'JSON', exact: true }).click()
  await page.getByLabel('Output format').click()
  await page.getByRole('button', { name: 'YAML', exact: true }).click()
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByLabel('Text input').fill('{"ready":true}')
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.locator('pre')).toContainText('ready: true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('user-selected bridges, QR payload, and no remote requests', async ({ page }) => {
  const remote: string[] = []
  page.on('request', (r) => {
    if (!r.url().startsWith('http://127.0.0.1:5199/') && /^https?:/.test(r.url())) remote.push(r.url())
  })
  const info = await page.evaluate(async () => {
    const url = '/src/engine/converters/index.ts'
    const { graph: g }: typeof import('../src/engine/converters') = await import(url)
    const plan = g.plan('csv', 'qr-png', ['json', 'base64'])
    const progress: number[] = []
    const qr = await g.run(
      { name: 'sample.csv', format: 'csv', blob: new Blob(['a,b\nred,5']) },
      plan,
      {},
      (event) => progress.push(event.progress),
    )
    const subs = await g.run(
      { name: 'test.srt', format: 'srt', blob: new Blob(['1\n00:00:01,000 --> 00:00:02,000\nHello']) },
      g.plan('srt', 'json', ['vtt', 'txt']),
    )
    const pageHTML = '<img src="https://example.org/image.png"><h1>Headline</h1>'
    const text = await g.run(
      { name: 'page.html', format: 'html', blob: new Blob([pageHTML]) },
      g.route('html', 'txt'),
    )
    return {
      type: qr.blob.type,
      subs: await subs.blob.text(),
      progress,
      content: await text.blob.text(),
      nodes: g.nodes.size,
      edges: [...g.edges.values()].flat().length,
    }
  })
  console.log('Graph size', info.nodes, 'formats', info.edges, 'edges')
  expect(info.content).toBe('Headline')
  expect(JSON.parse(info.subs)).toEqual(['Hello'])
  expect(info.type).toBe('image/png')
  expect(info.progress).toEqual([...info.progress].sort((a, b) => a - b))
  expect(info.progress.at(-1)).toBe(1)
  expect(remote).toEqual([])
})

test('mixed batch packs outputs and resets cleanly', async ({ page }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page
    .locator('[type=file]')
    .setInputFiles(
      ['txt', 'md'].map((ext) => ({
        name: 'input.' + ext,
        mimeType: 'text/plain',
        buffer: Buffer.from('A sample'),
      })),
    )
  await expect(button('Input format')).toContainText('Mixed')
  await button('Output format').click()
  await button('PDF').click()
  await button('Convert').click()
  const download = page.waitForEvent('download')
  await button('Download').click()
  const data = await (await download).createReadStream()
  const parts: Buffer[] = []
  for await (const b of data) parts.push(b)
  const archive = await JSZip.loadAsync(Buffer.concat(parts))
  expect(Object.keys(archive.files)).toEqual(['input.pdf', '1-input.pdf'])
  await button('Reset').click()
  await expect(page.locator('.drop')).toBeVisible()
})

// Smoke-test the complete registration table, including self-edges for
// re-encoding, with input data matched to each converter's schema.
test('every registered non-media transformation returns a real output', async ({ page }) => {
  const doc = new JSZip()
  doc.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
  )
  doc.file(
    'word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Titanium</w:t></w:r></w:p></w:body></w:document>',
  )
  const errors = await page.evaluate(
    async (docx) => {
      const url = '/src/engine/converters/index.ts'
      const { graph: g }: typeof import('../src/engine/converters') = await import(url)
      const samples: Record<string, string | Blob> = {
        url: 'https://example.com/',
        html: '<b>Item</b>',
        md: '# Item',
        txt: 'Hello World',
        xml: '<root>item</root>',
        yaml: 'key: value',
        csv: 'name,lat,lon\na,2,3',
        json: '[{"start":0,"end":500,"text":"Hello"}]',
        svg: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="blue"/></svg>',
        docx: new Blob([Uint8Array.from(atob(docx), (c) => c.charCodeAt(0))]),
        obj: 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3',
        srt: '1\n00:00:01,000 --> 00:00:03,000\nText',
        vtt: 'WEBVTT\n\n00:01.000 --> 00:03.000\nText',
        lrc: '[00:01.00]Text',
        file: 'data',
        base64: 'YQ==',
        hex: '61',
        binary: '01100001',
        jwt: 'eyJhbGciOiJub25lIn0.eyJzdWIiOiIxIn0.',
        'hex-color': '#27BBFF',
        rgb: '10,20,30',
        hsl: '10, 20%, 30%',
        cmyk: '10,20,30,40',
        dd: '10, 20',
        dms: '10° 30′ 0″ N, 20° 10′ 0″ E',
        iso: '2020-01-01T00:00:00Z',
        local: '2020-01-01 00:00:00',
        unix: '0',
      }
      const source = (f: string): Asset => ({
        format: f,
        name: 'example.' + f,
        blob: new Blob([samples[f] ?? '2']),
      })
      for (const [f, t] of [
        ['svg', 'png'],
        ['png', 'jpg'],
        ['png', 'bmp'],
        ['png', 'webp'],
        ['png', 'avif'],
        ['png', 'ico'],
        ['csv', 'geojson'],
        ['csv', 'kml'],
        ['csv', 'gpx'],
        ['obj', 'stlb'],
        ['obj', 'stl'],
        ['txt', 'pdf'],
        ['txt', 'zip'],
        ['csv', 'xlsx'],
      ]) {
        samples[t] = (await g.run(source(f), g.route(f, t))).blob
      }
      const errors: string[] = []
      for (const e of [...g.edges.values()].flat()) {
        if (e.engineName === 'FFmpeg WASM') continue
        const a = source(e.from)
        try {
          const out = await g.run(a, [e], {
            html: '<p>Item</p>',
            batch: e.to === 'merge' ? [a, a] : [a],
          })
          if (!out.blob.size) throw new Error('Empty output')
        } catch (error) {
          errors.push(e.label + ' ' + String(error))
        }
      }
      return errors
    },
    await doc.generateAsync({ type: 'base64' }),
  )
  expect(errors).toEqual([])
})

test('all FFmpeg edges handle a blank video or silent audio stream', async ({ page }) => {
  test.setTimeout(180000)
  const failures = await page.evaluate(async (base64) => {
    const url = '/src/engine/converters/index.ts'
    const { graph: g }: typeof import('../src/engine/converters') = await import(url)
    const mp4 = {
      format: 'mp4',
      name: 'blank.mp4',
      blob: new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))]),
    }
    const inputs: Record<string, Asset> = { mp4 }
    const failures: string[] = []
    const edges = [...g.edges.values()].flat().filter((e) => e.engineName === 'FFmpeg WASM')
    for (const e of edges.sort((a, b) => Number(b.from === 'mp4') - Number(a.from === 'mp4'))) {
      try {
        const a = inputs[e.from]
        if (!a) throw new Error('Missing ' + e.from + ' test asset')
        const out = await g.run(a, [e], { duration: 0.4 })
        if (out.blob.size < 32) throw new Error('Output too small')
        if (e.from === 'mp4' && e.to !== 'mp4') inputs[e.to] = out
      } catch (error) {
        failures.push(e.label + ' ' + String(error))
      }
    }
    return failures
  }, readFileSync('tests/blank.mp4').toString('base64'))
  expect(failures).toEqual([])
})
