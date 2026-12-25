import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const base = (process.env.TITANIUM_URL || 'http://127.0.0.1:8080') + '/api'
const sample = (name) => readFile(new URL('./' + name, import.meta.url))
async function create(payload) {
  return fetch(base + '/jobs', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
}
async function run(
  from,
  to,
  data,
  { options = {}, via = [], mime = 'application/octet-stream', invalid = false } = {},
) {
  const sources = Array.isArray(from) ? from : [from]
  const files = Array.isArray(from) ? data : [data]
  const response = await create({ sources, to, via, options })
  assert.equal(response.status, 201, from + ' to ' + to + ' job creation failed')
  const { id, token, paths } = await response.json()
  const url = base + '/jobs/' + id,
    headers = { Authorization: 'Bearer ' + token }
  try {
    const body = new FormData()
    files.forEach((value, i) =>
      body.append('files', new Blob([value], { type: mime }), 'input.' + sources[i]),
    )
    const upload = await fetch(url + '/files', { method: 'POST', headers, body })
    assert.equal(upload.status, 202, await upload.text())
    const response = await fetch(url + '/events', { headers, signal: AbortSignal.timeout(90000) })
    assert.match(response.headers.get('content-type'), /text\/event-stream/)
    const events = (await response.text())
      .split('\n')
      .filter((l) => l.startsWith('data: '))
      .map((l) => JSON.parse(l.slice(6)))
    const last = events.at(-1)
    assert.equal(events[0].phase, 'uploading')
    if (invalid) {
      assert.equal(last.phase, 'failed')
      return last.error
    }
    assert.equal(last.phase, 'ready', from + ' to ' + to + ' ' + last.error)
    assert.ok(events.some((e) => e.phase === 'converting'))
    assert.ok(events.every((e) => !('paths' in e)))
    const bytes = []
    for (const item of last.outputs) {
      const res = await fetch(url + '/download/' + item.index, { headers })
      assert.equal(res.status, 200)
      assert.match(res.headers.get('content-disposition'), /attachment/)
      const b = Buffer.from(await res.arrayBuffer())
      assert.equal(b.length, item.size)
      bytes.push(b)
    }
    return { out: bytes[0], files: bytes, paths: paths[0].map((e) => e.to), events }
  } finally {
    const deleted = await fetch(url, { headers, method: 'DELETE' })
    assert.equal(deleted.status, 204)
  }
}
const txt = async (...args) => (await run(...args)).out.toString()
const csv = 'city,lat,lon\nLondon,51.5,-0.1'
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="red"/></svg>'
test('health, catalog and job boundary', async () => {
  const { nodes, edges } = await (await fetch(base + '/catalog')).json()
  assert.equal(new Set(nodes.map((n) => n.category)).size, 12)
  for (const e of edges)
    assert.ok(e.cost > 0 && [e.from, e.to].every((id) => nodes.some((n) => n.id === id)))
  assert.equal((await create({ sources: ['txt'], to: 'mp4' })).status, 400)
  assert.equal((await create({ sources: ['png'], to: 'jpg', options: { width: -1 } })).status, 400)
  const { id, token } = await (await create({ sources: ['csv'], to: 'json' })).json()
  const url = base + '/jobs/' + id
  assert.equal((await fetch(url)).status, 404)
  assert.equal(
    (await fetch(url + '/events', { headers: { Authorization: 'Bearer invalid' } })).status,
    404,
  )
  assert.equal(
    (await fetch(url, { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } })).status,
    204,
  )
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer ' + token } })).status, 404)
  assert.match(await run('txt', 'html', 'hello', { mime: 'image/png', invalid: true }), /MIME/)
  assert.match(await run('jpg', 'png', 'invalid', { invalid: true }), /signature/)
  assert.match(await run('url', 'html', 'http://127.0.0.1/', { invalid: true }), /blocked/)
})
test('weighted data routes, XML and real spreadsheets', async () => {
  const { paths, out, events } = await run('csv', 'yaml', csv)
  assert.deepEqual(paths, ['json', 'yaml'])
  assert.match(out.toString(), /London/)
  assert.ok(events.some((e) => e.index === 1))
  const xml = await txt('json', 'xml', '{"city":{"name":"London"}}')
  assert.equal(JSON.parse(await txt('xml', 'json', xml)).city.name, 'London')
  const xlsx = (await run('csv', 'xlsx', csv)).out
  assert.equal(JSON.parse(await txt('xlsx', 'json', xlsx))[0].city, 'London')
  if (!process.env.NO_OFFICE)
    assert.match((await run('xlsx', 'pdf', xlsx)).out.toString('ascii', 0, 5), /%PDF-/)
})
test('Office to PDF to bitmap, merge, rotate and split', { skip: !!process.env.NO_OFFICE }, async () => {
  const { paths, out } = await run('docx', 'png', await sample('sample.docx'))
  assert.deepEqual(paths, ['pdf', 'png'])
  assert.equal(out.toString('ascii', 1, 4), 'PNG')
  const pdf = (await run('pptx', 'pdf', await sample('sample.pptx'))).out
  assert.match(await txt('pdf', 'txt', pdf), /TITANIUM/)
  const merged = (await run(['pdf', 'pdf'], 'merge', [pdf, pdf])).out
  const single = (await run('pdf', 'split', merged, { options: { pages: '2' } })).out
  const rotated = (await run('pdf', 'rotate', single, { options: { angle: 90 } })).out
  assert.equal(rotated.toString('ascii', 0, 5), '%PDF-')
})
test('server HTML rendering and QR', async () => {
  assert.match(await txt('html', 'md', '<h1>Real</h1>'), /# Real/)
  assert.match(await txt('url', 'qr-svg', 'https://example.com'), /<svg/)
  const pdf = (await run('md', 'pdf', '# Workbench')).out
  assert.match(await txt('pdf', 'txt', pdf), /Workbench/)
  assert.equal((await run('html', 'screenshot', '<p>Render</p>')).out.toString('ascii', 1, 4), 'PNG')
})
test('public link fetch and screenshot', { skip: !process.env.TEST_PUBLIC_URL }, async () => {
  const url = process.env.TEST_PUBLIC_URL
  assert.equal((await run('url', 'pdf', url)).out.toString('ascii', 0, 5), '%PDF-')
  assert.ok((await txt('url', 'md', url)).trim().length)
  assert.equal((await run('url', 'screenshot', url)).out.toString('ascii', 1, 4), 'PNG')
})
test('raster codecs, SVG, palette and resize', async () => {
  const png = (await run('svg', 'png', svg, { options: { width: 44 } })).out
  assert.equal(png.readUInt32BE(16), 44)
  assert.match(await txt('png', 'palette-hex', png), /#ff0000/)
  for (const f of ['bmp', 'ico', 'webp', 'jpg', 'avif']) {
    const data = (await run('png', f, png)).out
    assert.equal((await run(f, 'png', data)).out.toString('ascii', 1, 4), 'PNG')
  }
})
test('video, audio, capture and explicit PCM bridge', async () => {
  const mp4 = await sample('blank.mp4')
  const mp3 = await run('mp4', 'mp3', mp4, { via: ['wav'], options: { duration: 0.25, bitrate: 128 } })
  assert.deepEqual(mp3.paths, ['wav', 'mp3'])
  assert.ok(mp3.out.length > 1000)
  assert.equal((await run('mp4', 'png', mp4)).out.toString('ascii', 1, 4), 'PNG')
  const webm = (await run('mp4', 'webm', mp4)).out
  assert.equal((await run('webm', 'gif', webm)).out.toString('ascii', 0, 3), 'GIF')
})
test('ZIP and TAR.GZ individual downloads', async () => {
  for (const f of ['zip', 'tar.gz']) {
    const archive = (await run(['txt', 'txt'], f, ['hello', 'two'])).out
    const extracted = await run(f, 'extract', archive)
    assert.deepEqual(extracted.files.map((b) => b.toString()).sort(), ['hello', 'two'])
  }
})
test('subtitles, encoding, hashing, units and coordinates', async () => {
  const vtt = await txt('srt', 'vtt', '1\n00:00:01,000 --> 00:00:03,000\nCaption', {
    options: { offset: 123 },
  })
  assert.match(vtt, /00:00:01.123/)
  assert.equal(
    await txt('txt', 'sha-256', 'abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
  assert.equal(await txt('base64', 'txt', 'SGVsbG8='), 'Hello')
  assert.equal(await txt('°F', '°C', '212'), '100')
  assert.equal(await txt('px', 'rem', '32'), '2')
})
test('GIS shape and mesh round trips', async () => {
  const kml = await txt('csv', 'kml', csv)
  const geo = JSON.parse(await txt('kml', 'geojson', kml))
  assert.deepEqual(geo.features[0].geometry.coordinates, [-0.1, 51.5])
  const stl = (await run('obj', 'stlb', 'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3')).out
  assert.match(await txt('stlb', 'obj', stl), /f 1 2 3/)
})

test('automatic expiry with a short test TTL', { skip: !process.env.TEST_EXPIRY }, async () => {
  const { id, token, ttlSeconds } = await (await create({ sources: ['txt'], to: 'upper' })).json()
  assert.ok(ttlSeconds <= 30, 'Use a test server with JOB_TTL_SECONDS at most 30.')
  const headers = { Authorization: 'Bearer ' + token },
    url = base + '/jobs/' + id
  const body = new FormData()
  body.append('files', new Blob(['erase me']), 'note.txt')
  assert.equal((await fetch(url + '/files', { method: 'POST', headers, body })).status, 202)
  assert.match(await (await fetch(url + '/events', { headers })).text(), /ready/)
  await new Promise((resolve) => setTimeout(resolve, (ttlSeconds + 1) * 1000))
  assert.equal((await fetch(url + '/download/0', { headers })).status, 404)
})
