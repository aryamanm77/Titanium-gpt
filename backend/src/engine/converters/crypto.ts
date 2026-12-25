import { bytes, read, check, pretty, type Registry, type FormatNode } from '../types.js'

function base64(data: Uint8Array) {
  let s = ''
  for (let i = 0; i < data.length; i += 24576)
    s += btoa(String.fromCharCode(...data.subarray(i, i + 24576)))
  return s
}
function encode(data: Uint8Array, to: string) {
  if (to === 'base64') return base64(data)
  let output = ''
  for (const n of data)
    output += to === 'hex' ? n.toString(16).padStart(2, '0') : n.toString(2).padStart(8, '0')
  return output
}
function decode(text: string, format: string) {
  const s = text.replace(/^data:[^,]*;base64,/, '').replace(/\s/g, '')
  if (format === 'base64')
    return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
  const n = format === 'hex' ? 2 : 8
  check(
    s.length % n === 0 && (n === 2 ? /^[0-9a-f]*$/i : /^[01]*$/).test(s),
    'Invalid ' + format + ' byte sequence.',
  )
  const result = new Uint8Array(s.length / n)
  for (let i = 0; i < s.length; i += n) result[i / n] = parseInt(s.slice(i, i + n), n === 2 ? 16 : 2)
  return result
}
export function cryptoTools(
  { node, edge }: Registry,
  nodes: Map<string, FormatNode>,
  digest: (name: string, blob: Blob) => Promise<string>,
) {
  const encodings = ['base64', 'hex', 'binary'],
    hashes = ['md5', 'sha-1', 'sha-256', 'sha-512']
  node('file', 'crypto', 'Raw file', 'bin', false)

  for (const f of encodings) node(f, 'crypto', f === 'hex' ? 'Hex bytes' : undefined, 'txt')
  for (const f of hashes) node(f, 'crypto', undefined, 'txt', true, false)
  for (const f of ['png', 'svg']) node('qr-' + f, 'web', 'QR ' + f.toUpperCase(), f, false, false)
  quick({ node, edge })
  for (const { id: f, input, text, category } of nodes.values()) {
    if (!input || category === 'units' || ['px', 'em', 'rem'].includes(f)) continue
    if (encodings.includes(f)) {
      for (const to of [...encodings, 'txt', 'file'])
        if (f !== to)
          edge(
            f,
            to,
            'TextDecoder',
            async (a) => {
              const data = decode(await read(a), f)
              return to === 'file'
                ? new Blob([data])
                : to === 'txt'
                  ? new TextDecoder('utf-8', { fatal: true }).decode(data)
                  : encode(data, to)
            },
            1,
            'direct',
          )
    } else
      for (const to of encodings)
        edge(
          f,
          to,
          'Uint8Array',
          async (a) => {
            check(
              a.blob.size <= (to === 'binary' ? 2 : 32) * 1024 * 1024,
              'Input too large for a text encoding.',
            )
            const data = await bytes(a)
            if (to === 'binary') return Array.from(data, (v) => v.toString(2).padStart(8, '0')).join('')
            return Buffer.from(data).toString(to === 'base64' ? 'base64' : 'hex')
          },
          2,
          to === 'base64' ? undefined : 'terminal',
        )
    for (const to of hashes) edge(f, to, 'Node crypto', async (a) => digest(to, a.blob), 2, 'both')
    if (text)
      for (const to of ['png', 'svg'])
        edge(
          f,
          'qr-' + to,
          'QRCode',
          async (a) => {
            check(a.blob.size <= 4096, 'QR data is too large. Shorten the input.')
            const QR = (await import('qrcode')).default,
              s = await read(a)
            check(s, 'Enter data to encode.')
            if (to === 'svg')
              return new Blob([await QR.toString(s, { type: 'svg' })], { type: 'image/svg+xml' })
            const url = await QR.toDataURL(s, { width: 768 })
            return new Blob([decode(url, 'base64')], { type: 'image/png' })
          },
          2,
          'terminal',
        )
  }
}

export function quick({ node, edge }: Registry) {
  node('jwt', 'crypto', 'JWT', 'txt')
  for (const f of ['upper', 'lower', 'title', 'snake', 'camel', 'kebab']) {
    node(
      f,
      'crypto',
      {
        upper: 'UPPERCASE',
        lower: 'lowercase',
        title: 'Title Case',
        snake: 'snake_case',
        camel: 'camelCase',
        kebab: 'kebab-case',
      }[f],
      'txt',
      true,
      false,
    )
    edge(
      'txt',
      f,
      'Unicode',
      async (a) => {
        const s = await read(a)
        if (f === 'upper') return s.toUpperCase()
        if (f === 'lower') return s.toLowerCase()
        const words =
          s
            .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
            .toLowerCase()
            .match(/[\p{L}\p{N}]+/gu) ?? []
        return words
          .map((w, i) =>
            f === 'title' || (f === 'camel' && i) ? w.charAt(0).toUpperCase() + w.slice(1) : w,
          )
          .join({ snake: '_', title: ' ', kebab: '-' }[f] ?? '')
      },
      1,
      'terminal',
    )
  }
  edge('jwt', 'json', 'TextDecoder', async (a) => {
    const parts = (await read(a)).trim().split('.')
    check(parts.length === 3, 'Expected a three-part JWT.')
    const [header, payload] = parts
      .slice(0, 2)
      .map((s) => JSON.parse(new TextDecoder().decode(decode(s, 'base64'))))
    return pretty({ header, payload, signatureVerified: false })
  })
}
