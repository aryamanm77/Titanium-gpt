import { pathToFileURL } from 'node:url'
import { basename, resolve } from 'node:path'
import { check, bytes, type Registry, stem } from '../types.js'
import { cli, materialize, product, temp } from '../native.js'

function pages(spec: string, n: number) {
  const indices: number[] = []
  for (const part of spec.split(',')) {
    check(/^\s*\d+\s*(-\s*\d+)?\s*$/.test(part), 'Enter pages like 1,3-5.')
    const [first, last = first] = part.split('-').map(Number)
    check(
      first > 0 && first <= last && last <= n && indices.length + last - first < 2000,
      'Page range out of bounds.',
    )
    for (let i = first; i <= last; i++) indices.push(i - 1)
  }
  return indices
}
export function documents({ node, edge }: Registry) {
  for (const f of ['pdf', 'docx', 'pptx']) node(f, 'documents', undefined, f, false)
  for (const f of ['merge', 'split', 'rotate'])
    node(f, 'documents', f[0].toUpperCase() + f.slice(1) + ' PDF', 'pdf', false, false)
  for (const f of ['docx', 'xlsx', 'pptx'])
    edge(
      f,
      'pdf',
      'LibreOffice',
      async (a, _, p) => {
        const path = await materialize(a, f)
        const profile = pathToFileURL(temp('profile')).href
        p(0.12)
        await cli('libreoffice', [
          '-env:UserInstallation=' + profile,
          '--headless',
          '--nologo',
          '--nodefault',
          '--norestore',
          '--nolockcheck',
          '--convert-to',
          'pdf',
          '--outdir',
          process.cwd(),
          path,
        ])
        return product(a, 'pdf', resolve(stem(basename(path)) + '.pdf'))
      },
      3,
    )
  for (const to of ['merge', 'split', 'rotate'])
    edge(
      'pdf',
      to,
      'pdf-lib',
      async (a, o, p) => {
        const list = to === 'merge' ? o.batch || [] : [a]
        check(
          to !== 'merge' || (list.length > 1 && list.every((item) => item.format === 'pdf')),
          'Merge needs at least two PDFs.',
        )
        const { PDFDocument, degrees } = await import('pdf-lib')
        const result = await PDFDocument.create()
        for (const [index, item] of list.entries()) {
          const doc = await PDFDocument.load(await bytes(item))
          const ids =
            to === 'split'
              ? pages(o.pages || String(o.page || 1), doc.getPageCount())
              : doc.getPageIndices()
          for (const page of await result.copyPages(doc, ids)) {
            if (to === 'rotate')
              page.setRotation(degrees((page.getRotation().angle + (o.angle || 90)) % 360))
            result.addPage(page)
          }
          p((index + 1) / (list.length + 1))
        }
        return new Blob([new Uint8Array(await result.save())], { type: 'application/pdf' })
      },
      1,
      'both',
    )
  for (const to of ['png', 'jpg', 'txt'])
    edge(
      'pdf',
      to,
      'Poppler',
      async (a, o, p) => {
        const input = await materialize(a, 'pdf'),
          prefix = temp('render')
        p(0.15)
        if (to === 'txt') {
          await cli('pdftotext', ['-layout', '-enc', 'UTF-8', input, prefix + '.txt'])
        } else {
          const page = String(o.page || 1)
          await cli('pdftoppm', [
            '-f',
            page,
            '-l',
            page,
            '-singlefile',
            '-scale-to',
            '2000',
            ...(to === 'png' ? ['-png'] : ['-jpeg', '-jpegopt', 'quality=' + (o.quality || 90)]),
            input,
            prefix,
          ])
        }
        return product(a, to, prefix + '.' + to)
      },
      2,
    )
}
