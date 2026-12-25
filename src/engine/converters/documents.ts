import { check, bytes, read, type Registry, type Options, type Progress } from '../types'
import { plain, markdown } from './web'
import { encode, canvas } from './images'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

function pages(spec: string | undefined, n: number) {
  if (!spec) return Array.from({ length: n }, (_, i) => i)
  return spec.split(',').flatMap((part) => {
    const [a, b = a, ...rest] = part.split('-').map(Number)
    check(
      !rest.length && Number.isInteger(a) && Number.isInteger(b) && a >= 1 && a <= b && b <= n,
      'Enter a valid page range, e.g. 1,3-5.',
    )
    return Array.from({ length: b - a + 1 }, (_, i) => a + i - 1)
  })
}
async function makePDF(text: string, progress: Progress) {
  const { PDFDocument, StandardFonts } = await import('pdf-lib')
  const pdf = await PDFDocument.create(),
    font = await pdf.embedFont(StandardFonts.Helvetica)
  const ctx = canvas(1020, 40)
  ctx.font = '24px sans-serif'
  const lines: string[] = []
  for (const row of text.replaceAll('\t', '    ').split(/\r?\n/)) {
    let line = ''
    for (const ch of row) {
      if (ctx.measureText(line + ch).width > 1000) {
        lines.push(line)
        line = ''
      }
      line += ch
    }
    lines.push(line)
  }
  let page = pdf.addPage([595, 842])
  for (const [i, line] of lines.entries()) {
    if (i && i % 42 === 0) page = pdf.addPage([595, 842])
    const y = 784 - (i % 42) * 18
    try {
      font.encodeText(line)
      page.drawText(line, { x: 44, y, font, size: 12, maxWidth: 510 })
    } catch {
      ctx.clearRect(0, 0, 1020, 40)
      ctx.fillText(line, 0, 28)
      page.drawImage(await pdf.embedPng(ctx.canvas.toDataURL()), {
        x: 44,
        y: y - 6,
        width: 510,
        height: 20,
      })
    }
    if (i % 42 === 0) progress(i / lines.length)
  }
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' })
}
export function documents({ node, edge }: Registry) {
  node('pdf', 'documents', 'PDF', 'pdf', false)
  node('docx', 'documents', 'DOCX', 'docx', false)
  node('merge', 'documents', 'Merge PDFs', 'pdf', false, false)
  node('split', 'documents', 'Split PDF', 'pdf', false, false)
  for (const to of ['txt', 'html'])
    edge('docx', to, 'Mammoth', async (a) => {
      const { default: m } = await import('mammoth')
      const input = { arrayBuffer: await a.blob.arrayBuffer() }
      return (await (to === 'txt' ? m.extractRawText(input) : m.convertToHtml(input))).value
    })
  for (const from of ['txt', 'md', 'html'])
    edge(
      from,
      'pdf',
      'pdf-lib',
      async (a, _, progress) => {
        const s = await read(a)
        return makePDF(from === 'txt' ? s : plain(from === 'md' ? await markdown(s) : s), progress)
      },
      3,
      'terminal',
    )
  for (const to of ['merge', 'split'])
    edge(
      'pdf',
      to,
      'pdf-lib',
      async (a, o, progress) => {
        const { PDFDocument } = await import('pdf-lib')
        const list = to === 'merge' ? (o.batch ?? []) : [a]
        check(
          to === 'split' || (list.length > 1 && list.every((f) => f.format === 'pdf')),
          'Add at least two PDF files to merge.',
        )
        const pdf = await PDFDocument.create()
        for (const [i, item] of list.entries()) {
          const doc = await PDFDocument.load(await bytes(item))
          const indices = pages(
            to === 'split' ? o.pages || String(o.page || 1) : undefined,
            doc.getPageCount(),
          )
          for (const page of await pdf.copyPages(doc, indices)) pdf.addPage(page)
          progress((i + 1) / list.length)
        }
        return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' })
      },
      1,
      'both',
    )
  for (const to of ['png', 'jpg', 'txt'])
    edge(
      'pdf',
      to,
      'PDF.js',
      async (a, o: Options, progress) => {
        const lib = await import('pdfjs-dist')
        lib.GlobalWorkerOptions.workerSrc = worker
        const doc = await lib.getDocument({
          data: await bytes(a),
          isEvalSupported: false,
          useSystemFonts: true,
        }).promise
        try {
          if (to === 'txt') {
            const rows: string[] = []
            for (let i = 1; i <= doc.numPages; i++) {
              const page = await doc.getPage(i)
              rows.push(
                (await page.getTextContent()).items
                  .map((t) => ('str' in t ? t.str + (t.hasEOL ? '\n' : ' ') : ''))
                  .join(''),
              )
              progress(i / doc.numPages)
            }
            return rows.join('\n\n')
          }
          const page = await doc.getPage(o.page || 1)
          const viewport = page.getViewport({ scale: 2 })
          const ctx = canvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
          await page.render({ canvas: ctx.canvas, viewport }).promise
          return encode(ctx, to, o.quality)
        } finally {
          await doc.destroy()
        }
      },
      3,
    )
}
