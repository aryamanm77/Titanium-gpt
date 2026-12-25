import { check, read, type Registry } from '../types'

export const escapeXML = (s: string) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function fragment(html: string) {
  // Template content stays inert, including linked media.
  const t = document.createElement('template')
  t.innerHTML = html
  t.content
    .querySelectorAll('script,style,iframe,object,link,meta,title,noscript')
    .forEach((n) => n.remove())
  return t.content
}
export function plain(html: string) {
  const tree = fragment(html)
  tree
    .querySelectorAll('br,p,div,li,tr,section,h1,h2,h3,h4,h5,h6,blockquote,pre')
    .forEach((el) => el.after('\n'))
  tree.querySelectorAll('td,th').forEach((el) => el.after('\t'))
  return tree.textContent?.replace(/\n{3,}/g, '\n\n').trim() || ''
}
export async function markdown(s: string) {
  return (await import('marked')).marked.parse(s)
}
export function web({ node, edge }: Registry) {
  node('url', 'web', 'URL', 'txt')
  node('html', 'web')
  node('md', 'documents', 'Markdown')
  node('txt', 'documents', 'Plain text')
  edge('url', 'html', 'Pasted HTML', async (a, o) => {
    const url = new URL((await read(a)).trim())
    check(/^https?:$/.test(url.protocol), 'Use an HTTP or HTTPS link.')
    check(o.html?.trim(), 'Paste the page HTML to convert the linked page locally.')
    return '<!-- Source: ' + escapeXML(url.href).replaceAll('--', '%2D%2D') + ' -->\n' + o.html
  })
  edge('url', 'txt', 'URL', async (a) => new URL((await read(a)).trim()).href, 2, 'terminal')
  edge('html', 'md', 'Turndown', async (a) => {
    const { default: Turndown } = await import('turndown')
    return new Turndown({ headingStyle: 'atx' }).turndown(fragment(await read(a)))
  })
  edge('html', 'txt', 'DOM', async (a) => plain(await read(a)))
  edge('md', 'html', 'Marked', async (a) => markdown(await read(a)))
  edge('md', 'txt', 'Marked + DOM', async (a) => plain(await markdown(await read(a))))
  edge('txt', 'md', 'TypeScript', async (a) =>
    (await read(a))
      .replace(/([\\*_`#>\[\]~|+!-])/g, '\\$1')
      .replaceAll('<', '&lt;')
      .replace(/\r?\n/g, '  \n'),
  )
  edge('txt', 'html', 'TypeScript', async (a) => '<pre>' + escapeXML(await read(a)) + '</pre>')
}
