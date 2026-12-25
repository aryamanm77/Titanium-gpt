import { marked } from 'marked'
import Turndown from 'turndown'

import { read, check, type Registry, type Asset, type Progress } from '../types.js'
import { fetchResource } from '../network.js'
import { product, temp } from '../native.js'

export const escapeXML = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
async function documentFor(html: string) {
  const { JSDOM } = await import('jsdom')
  const doc = new JSDOM(html).window.document
  doc
    .querySelectorAll(
      'script,iframe,embed,object,applet,noscript,base,meta[http-equiv],form,video,audio',
    )
    .forEach((el) => el.remove())
  return doc
}
async function render(a: Asset, to: string, progress: Progress) {
  let html = await read(a),
    base = ''
  if (a.format === 'url') {
    const result = await fetchResource(html.trim())
    check(['text/html', 'application/xhtml+xml'].includes(result.type), 'This link must return HTML.')
    html = result.bytes.toString('utf8')
    base = result.url
  }
  if (a.format === 'txt') html = '<pre style="white-space:pre-wrap">' + escapeXML(html) + '</pre>'
  if (a.format === 'md') html = await marked.parse(html)
  const doc = await documentFor(html)
  if (base) {
    const link = doc.createElement('base')
    link.href = base
    doc.head.prepend(link)
  }
  progress(0.25)
  const { chromium } = await import('playwright-core')
  const browser = await chromium.launch({
    env: {
      HOME: process.cwd(),
      TMPDIR: process.cwd(),
      PATH: process.env.PATH || '/usr/bin:/bin',
      LANG: 'C.UTF-8',
    },
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    headless: true,
    args: [
      '--disable-dev-shm-usage',
      '--disable-background-networking',
      '--disable-gpu',
      '--disable-quic',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  })
  try {
    const page = await browser.newPage({
      javaScriptEnabled: false,
      serviceWorkers: 'block',
      acceptDownloads: false,
      viewport: { width: 1440, height: 1000 },
    })
    let requests = 0,
      remaining = 12_000_000
    await page.route('**/*', async (route) => {
      const request = route.request()
      if (
        !base ||
        !['image', 'stylesheet', 'font'].includes(request.resourceType()) ||
        ++requests > 30 ||
        remaining <= 0
      )
        return route.abort()
      try {
        const res = await fetchResource(request.url(), Math.min(remaining, 1_500_000), 2)
        remaining -= res.bytes.length
        if (remaining < 0 || !/^(image\/|font\/|text\/css$)/.test(res.type)) return route.abort()
        return route.fulfill({ body: res.bytes, contentType: res.type })
      } catch {
        await route.abort().catch(() => {})
      }
    })
    const policy = doc.createElement('meta')
    policy.httpEquiv = 'Content-Security-Policy'
    const net = base ? ' https: http:' : ''
    policy.content =
      "default-src 'none'; style-src 'unsafe-inline'" +
      net +
      '; img-src data:' +
      net +
      '; font-src data:' +
      net
    doc.head.prepend(policy)
    await page.setContent('<!doctype html>' + doc.documentElement.outerHTML, {
      waitUntil: 'load',
      timeout: 30000,
    })
    progress(0.8)
    const path = temp(to === 'pdf' ? 'pdf' : 'png')
    if (to === 'pdf')
      await page.pdf({
        path,
        format: 'A4',
        printBackground: true,
        margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' },
      })
    else await page.screenshot({ path, type: 'png' })
    return product(a, to, path, to === 'pdf' ? 'pdf' : 'png')
  } finally {
    await browser.close()
  }
}
export function web({ node, edge }: Registry) {
  node('url', 'web', 'URL', 'txt')
  node('html', 'web')
  node('md', 'documents', 'Markdown')
  node('txt', 'documents', 'Plain text')
  node('screenshot', 'web', 'Screenshot PNG', 'png', false, false)
  edge('url', 'html', 'HTTP', async (a) => {
    const r = await fetchResource((await read(a)).trim())
    check(['text/html', 'application/xhtml+xml'].includes(r.type), 'This link must return HTML.')
    return r.bytes.toString('utf8')
  })
  edge('html', 'md', 'Turndown', async (a) =>
    new Turndown({ headingStyle: 'atx' }).turndown((await documentFor(await read(a))).body.innerHTML),
  )
  edge('html', 'txt', 'HTML parser', async (a) => {
    const doc = await documentFor(await read(a))
    doc.querySelectorAll('style').forEach((el) => el.remove())
    doc.querySelectorAll('br,p,div,li,tr,h1,h2,h3,h4,h5,h6,pre').forEach((el) => el.after('\n'))
    return doc.body.textContent?.replace(/\n{3,}/g, '\n\n').trim() || ''
  })
  edge('md', 'html', 'Marked', async (a) => marked.parse(await read(a)))
  edge('txt', 'html', 'HTML', async (a) => '<pre>' + escapeXML(await read(a)) + '</pre>')
  edge('txt', 'md', 'Markdown', async (a) =>
    (await read(a))
      .replace(/([\\*_`#>\[\]~|+!-])/g, '\\$1')
      .replaceAll('<', '&lt;')
      .replace(/\r?\n/g, '  \n'),
  )
  for (const f of ['url', 'html', 'md', 'txt'])
    edge(f, 'pdf', 'Chromium', async (a, _, p) => render(a, 'pdf', p), 4, 'terminal')
  for (const f of ['url', 'html'])
    edge(f, 'screenshot', 'Chromium', async (a, _, p) => render(a, 'screenshot', p), 4, 'terminal')
}
