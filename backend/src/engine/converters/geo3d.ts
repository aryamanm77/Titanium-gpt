import { bytes, check, pretty, read, type Registry } from '../types.js'
import { csv, rows, xml } from './data.js'
import { escapeXML } from './web.js'

type Point = number[]
type Shape = { name: string; kind: 'Point' | 'LineString' | 'Polygon'; points: Point[] }
function validate(parts: Shape[]) {
  check(parts.length, 'No supported geometries found.')
  for (const { kind, points } of parts) {
    check(
      ['Point', 'LineString', 'Polygon'].includes(kind) && Array.isArray(points) && points.length,
      'Expected a point, line or polygon.',
    )
    for (const p of points)
      check(
        Array.isArray(p) &&
          p.length >= 2 &&
          p.every(Number.isFinite) &&
          Math.abs(p[0]) <= 180 &&
          Math.abs(p[1]) <= 90,
        'Invalid longitude or latitude.',
      )
  }
  return parts
}
async function shapes(s: string, f: string): Promise<Shape[]> {
  if (f === 'geojson') {
    const geo = JSON.parse(s)
    const features = geo.type === 'FeatureCollection' ? geo.features : [geo]
    return validate(
      features.map(
        (feature: {
          geometry?: { type: string; coordinates: Point | Point[] | Point[][] }
          properties?: { name?: string }
        }) => {
          const g = feature.geometry || (feature as NonNullable<typeof feature.geometry>)
          const kind = g.type
          return {
            name: String(feature.properties?.name ?? ''),
            kind,
            points:
              kind === 'Point' ? [g.coordinates] : kind === 'Polygon' ? g.coordinates[0] : g.coordinates,
          }
        },
      ),
    )
  }
  if (f === 'csv') {
    const groups = new Map<string, Shape>()
    for (const [i, row] of (await rows(s)).entries()) {
      const r = Object.fromEntries(Object.entries(row).map(([k, v]) => [k.trim().toLowerCase(), v]))
      const lon = r.lon || r.longitude || r.lng,
        lat = r.lat || r.latitude
      check(lon?.trim() && lat?.trim(), 'CSV needs lat and lon columns.')
      const id = r.feature || String(i)
      const item = groups.get(id) ?? {
        name: r.name || '',
        kind: (r.geometry || 'Point') as Shape['kind'],
        points: [] as Point[],
      }
      item.points.push([Number(lon), Number(lat), ...(r.ele ? [Number(r.ele)] : [])])
      groups.set(id, item)
    }
    return validate([...groups.values()])
  }
  const doc = await xml(s)
  const name = (el: Element) => el.querySelector('name')?.textContent ?? ''
  if (f === 'kml')
    return validate(
      [...doc.querySelectorAll('Placemark')].map((el) => {
        const geom = el.querySelector('Point,LineString,Polygon')
        const raw = geom?.querySelector('coordinates')?.textContent?.trim()
        check(geom && raw, 'Missing KML coordinates.')
        return {
          name: name(el),
          kind: geom.localName as Shape['kind'],
          points: raw.split(/\s+/).map((p) => p.split(',').map(Number)),
        }
      }),
    )
  return validate(
    [...doc.querySelectorAll('wpt,trkseg,rte')].map((el) => {
      const single = el.localName === 'wpt'
      const pts = single ? [el] : [...el.querySelectorAll('trkpt,rtept')]
      const points = pts.map((p) => {
        const ele = p.querySelector('ele')?.textContent
        check(p.hasAttribute('lon') && p.hasAttribute('lat'), 'Missing GPX coordinates.')
        return [Number(p.getAttribute('lon')), Number(p.getAttribute('lat')), ...(ele ? [+ele] : [])]
      })
      return {
        name: name(el.localName === 'trkseg' ? el.parentElement! : el),
        kind: single ? 'Point' : 'LineString',
        points,
      }
    }),
  )
}
async function writeShapes(parts: Shape[], to: string) {
  if (to === 'geojson')
    return pretty({
      type: 'FeatureCollection',
      features: parts.map(({ name, kind, points }) => ({
        type: 'Feature',
        properties: { name },
        geometry: {
          type: kind,
          coordinates: kind === 'Point' ? points[0] : kind === 'Polygon' ? [points] : points,
        },
      })),
    })
  if (to === 'csv')
    return csv(
      parts.flatMap(({ name, kind, points }, i) =>
        points.map(([lon, lat, ele]) => ({ name, lat, lon, ele, feature: i + 1, geometry: kind })),
      ),
    )
  if (to === 'kml')
    return (
      '<kml xmlns="http://www.opengis.net/kml/2.2"><Document>' +
      parts
        .map(({ name, kind, points }) => {
          const coords = '<coordinates>' + points.map((p) => p.join(',')).join(' ') + '</coordinates>'
          return (
            '<Placemark><name>' +
            escapeXML(name) +
            '</name><' +
            kind +
            '>' +
            (kind === 'Polygon'
              ? '<outerBoundaryIs><LinearRing>' + coords + '</LinearRing></outerBoundaryIs>'
              : coords) +
            '</' +
            kind +
            '></Placemark>'
          )
        })
        .join('') +
      '</Document></kml>'
    )
  return (
    '<gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1" creator="TITANIUM">' +
    [...parts]
      .sort((a, b) => Number(b.kind === 'Point') - Number(a.kind === 'Point'))
      .map(({ name, kind, points }) => {
        const title = '<name>' + escapeXML(name) + '</name>'
        const single = kind === 'Point',
          tag = single ? 'wpt' : 'trkpt'
        const pts = points
          .map(
            ([lon, lat, ele]) =>
              '<' +
              tag +
              ' lat="' +
              lat +
              '" lon="' +
              lon +
              '">' +
              (ele === undefined ? '' : '<ele>' + ele + '</ele>') +
              (single ? title : '') +
              '</' +
              tag +
              '>',
          )
          .join('')
        return single ? pts : '<trk>' + title + '<trkseg>' + pts + '</trkseg></trk>'
      })
      .join('') +
    '</gpx>'
  )
}

function obj(s: string) {
  const vertices: Point[] = [],
    triangles: Point[][] = []
  for (const line of s.split('\n')) {
    const [tag, ...args] = line.split('#')[0].trim().split(/\s+/)
    if (tag === 'v') vertices.push(args.slice(0, 3).map(Number))
    if (tag === 'f') {
      const pts = args.map((spec) => {
        const i = Number(spec.split('/')[0])
        return vertices[i < 0 ? vertices.length + i : i - 1]
      })
      for (let i = 1; i < pts.length - 1; i++) triangles.push([pts[0], pts[i], pts[i + 1]])
    }
  }
  return triangles
}
function stl(d: Uint8Array) {
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength)
  const count = d.length >= 84 ? view.getUint32(80, true) : 0
  const triangles: Point[][] = []
  if (count && 84 + 50 * count === d.length) {
    for (let i = 0; i < count; i++)
      triangles.push(
        [0, 1, 2].map((k) => [0, 1, 2].map((j) => view.getFloat32(96 + i * 50 + k * 12 + j * 4, true))),
      )
  } else {
    const list = [...new TextDecoder().decode(d).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)].map((m) =>
      m.slice(1).map(Number),
    )
    for (let i = 0; i < list.length; i += 3) triangles.push(list.slice(i, i + 3))
  }
  return triangles
}
function normal([a, b, c]: Point[]) {
  const [x, y, z] = b.map((v, i) => v - a[i]),
    [u, v, w] = c.map((n, i) => n - a[i])
  const n = [y * w - z * v, z * u - x * w, x * v - y * u]
  return n.map((t) => t / (Math.hypot(...n) || 1))
}
export function geo({ node, edge }: Registry) {
  const formats = ['geojson', 'kml', 'gpx', 'csv']
  for (const f of formats) {
    if (f !== 'csv') node(f, 'geo', f === 'geojson' ? 'GeoJSON' : undefined)
    for (const to of formats)
      if (f !== to)
        edge(
          f,
          to,
          'TypeScript GIS',
          async (a) => writeShapes(await shapes(await read(a), f), to),
          2,
          f === 'csv' ? 'direct' : undefined,
        )
  }
  node('obj', 'geo')
  node('stl', 'geo', 'STL · ASCII', 'stl')
  node('stlb', 'geo', 'STL · Binary', 'stl', false)
  const mesh = ['obj', 'stl', 'stlb']
  for (const f of mesh)
    for (const to of mesh)
      if (f !== to)
        edge(f, to, 'Mesh', async (a) => {
          const t = f === 'obj' ? obj(await read(a)) : stl(await bytes(a))
          check(
            t.length &&
              t.every(
                (p) => p.length === 3 && p.every((v) => v?.length === 3 && v.every(Number.isFinite)),
              ),
            'Invalid triangle geometry.',
          )
          if (to === 'obj')
            return t
              .map(
                (p, i) =>
                  p.map((v) => 'v ' + v.join(' ')).join('\n') +
                  '\nf ' +
                  [1, 2, 3].map((k) => k + 3 * i).join(' '),
              )
              .join('\n')
          if (to === 'stl')
            return (
              'solid titanium\n' +
              t
                .map(
                  (p) =>
                    'facet normal ' +
                    normal(p).join(' ') +
                    '\nouter loop\n' +
                    p.map((v) => 'vertex ' + v.join(' ')).join('\n') +
                    '\nendloop\nendfacet',
                )
                .join('\n') +
              '\nendsolid titanium'
            )
          const buffer = new ArrayBuffer(84 + 50 * t.length),
            v = new DataView(buffer)
          v.setUint32(80, t.length, true)
          t.forEach((p, i) =>
            [normal(p), ...p].flat().forEach((n, k) => v.setFloat32(84 + i * 50 + k * 4, n, true)),
          )
          return new Blob([buffer], { type: 'model/stl' })
        })
}
