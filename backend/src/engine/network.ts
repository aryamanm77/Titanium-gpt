import { lookup } from 'node:dns/promises'
import http from 'node:http'
import https from 'node:https'
import ipaddr from 'ipaddr.js'
import { check } from './types.js'

// An optional, operator-controlled forward proxy must enforce the same
// public-destination policy on its own resolver, including DNS rechecks.
const proxy = process.env.TITANIUM_EGRESS_PROXY
const proxyEnv = { HTTP_PROXY: proxy, HTTPS_PROXY: proxy }
const httpAgent = proxy ? new http.Agent({ proxyEnv }) : undefined
const httpsAgent = proxy ? new https.Agent({ proxyEnv }) : undefined
export function publicAddress(value: string) {
  const ip = ipaddr.process(value)
  if (ip.range() !== 'unicast') return false
  if (ip.kind() === 'ipv6') return ip.match(ipaddr.parseCIDR('2000::/3'))
  return true
}
export async function fetchResource(
  raw: string,
  limit = 4_000_000,
  redirects = 4,
): Promise<{ bytes: Buffer; url: string; type: string }> {
  check(raw.length <= 4096 && redirects >= 0, 'Link is too long or has too many redirects.')
  const url = new URL(raw)
  const secure = url.protocol === 'https:'
  check(
    (secure || url.protocol === 'http:') && !url.port && !url.username && !url.password,
    'Use a public HTTP(S) link on its default port.',
  )
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = await lookup(host, { all: true, verbatim: false })
  check(
    addresses.length && addresses.every((a) => publicAddress(a.address)),
    'Private and reserved addresses are blocked.',
  )
  // Connect only to a verified address. TLS and the Host header still use
  // the original host name. A new resolution is required for each redirect.
  const response = await new Promise<http.IncomingMessage>((ok, fail) => {
    const req = (secure ? https : http).get(
      url,
      {
        ...(proxy
          ? { agent: secure ? httpsAgent : httpAgent }
          : {
              agent: false,
              family: addresses[0].family,
              lookup: (_name, _opts, callback) =>
                callback(null, addresses[0].address, addresses[0].family),
            }),
        signal: AbortSignal.timeout(12000),
        headers: { 'User-Agent': 'Titanium/2.0', 'Accept-Encoding': 'identity', Accept: '*/*' },
      },
      ok,
    )
    req.on('error', fail)
  })
  const code = response.statusCode ?? 0
  try {
    if ([301, 302, 303, 307, 308].includes(code) && response.headers.location) {
      return fetchResource(new URL(response.headers.location, url).href, limit, redirects - 1)
    }
    check(code >= 200 && code < 300, 'Remote site returned HTTP ' + code + '.')
    const chunks: Buffer[] = []
    let count = 0
    for await (const chunk of response) {
      count += chunk.length
      check(count <= limit, 'Remote resource exceeds size limit.')
      chunks.push(chunk)
    }
    return {
      bytes: Buffer.concat(chunks),
      url: url.href,
      type: response.headers['content-type']?.split(';')[0].trim().toLowerCase() || '',
    }
  } finally {
    response.destroy()
  }
}
