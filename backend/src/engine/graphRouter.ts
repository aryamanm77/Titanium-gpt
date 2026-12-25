import {
  check,
  file,
  stem,
  type Asset,
  type Edge,
  type RouteEdge,
  type FormatNode,
  type Options,
  type PipelineState,
  type Registry,
} from './types.js'

export class Topology<E extends RouteEdge = RouteEdge> {
  readonly nodes = new Map<string, FormatNode>()
  readonly edges = new Map<string, E[]>()
  constructor(nodes: FormatNode[] = [], edges: E[] = []) {
    for (const n of nodes) this.nodes.set(n.id, n)
    for (const e of edges) this.edges.set(e.from, [...(this.edges.get(e.from) ?? []), e])
  }
  // Keep terminal routes out of the queue. A more expensive, composable route
  // to the same node can still lead to a cheaper downstream conversion.
  routes(source: string) {
    const result = new Map<string, E[]>(),
      best = new Map<string, number>()
    const distances = new Map([[source, 0]])
    const queue = [{ id: source, cost: 0, path: [] as E[] }]
    while (queue.length) {
      queue.sort((a, b) => b.cost - a.cost)
      const { id, cost, path } = queue.pop()!
      if (cost !== distances.get(id)) continue
      for (const edge of this.edges.get(id) ?? []) {
        if ((path.length && edge.directOnly) || (edge.to === source && path.length)) continue
        const next = cost + edge.cost,
          chain = [...path, edge]
        if (next < (best.get(edge.to) ?? Infinity)) {
          best.set(edge.to, next)
          result.set(edge.to, chain)
        }
        if (!edge.terminal && next < (distances.get(edge.to) ?? Infinity)) {
          distances.set(edge.to, next)
          queue.push({ id: edge.to, cost: next, path: chain })
        }
      }
    }
    return result
  }
  route(from: string, to: string) {
    return this.routes(from).get(to) ?? []
  }
  plan(from: string, to: string, via: string[] = []) {
    const nodes = [from, ...via, to]
    const legs = nodes.slice(1).map((id, i) => this.route(nodes[i], id))
    return legs.some((leg) => !leg.length) ? [] : legs.flat()
  }
}
export class GraphRouter extends Topology<Edge> implements Registry {
  node: Registry['node'] = (
    id,
    category,
    title = id.toUpperCase(),
    extension = id,
    text = true,
    input = true,
    group,
  ) => {
    check(!this.nodes.has(id), 'Duplicate format ' + id)
    this.nodes.set(id, { id, category, title, extension, text, input, group })
  }
  edge: Registry['edge'] = (from, to, engineName, convert, cost = 1, scope, label) => {
    check(cost > 0, 'Edge cost must be positive')
    const edge: Edge = {
      from,
      to,
      engineName,
      cost,
      terminal: scope === 'terminal' || scope === 'both',
      directOnly: scope === 'direct' || scope === 'both',
      label: label ?? from + ' → ' + to,
      execute: async (a, options, progress) => {
        const output = await convert(a, options, progress)
        const node = this.nodes.get(to)!
        if (typeof output === 'string' || output instanceof Blob) {
          const blob =
            typeof output === 'string'
              ? new Blob([output], { type: 'text/plain;charset=utf-8' })
              : output
          return file(stem(a.name) + '.' + node.extension, to, blob)
        }
        return output
      },
    }
    this.edges.set(from, [...(this.edges.get(from) ?? []), edge])
  }
  async run(
    input: Asset,
    path: Edge[],
    options: Options = {},
    update: (state: PipelineState) => void = () => {},
  ) {
    check(path.length, 'Choose a supported conversion.')
    let asset = input,
      done = 0
    const applied = new Set<string>()
    const total = path.reduce((n, e) => n + e.cost, 0)
    for (const [index, edge] of path.entries()) {
      check(asset.format === edge.from, 'Invalid pipeline order.')
      let step = 0
      const report = (fraction: number, error?: string) => {
        if (Number.isFinite(fraction)) step = Math.max(step, Math.min(1, fraction))
        const progress = (done + edge.cost * step) / total
        update({
          index,
          step,
          progress,
          input: input.blob.size,
          output: step === 1 ? asset.blob.size : undefined,
          status: error ? 'error' : step === 1 && index === path.length - 1 ? 'done' : 'running',
          error,
        })
      }
      try {
        options.signal?.throwIfAborted()
        report(0)
        // A waypoint must not shift or trim the same timeline twice.
        const stepOptions = { ...options }
        if (applied.has(edge.engineName)) {
          if (edge.engineName === 'Timecode') stepOptions.offset = 0
          if (edge.engineName === 'FFmpeg') {
            stepOptions.start = 0
            stepOptions.duration = undefined
          }
        }
        asset = await edge.execute(asset, stepOptions, (n) => report(Math.min(0.999, n)))
        applied.add(edge.engineName)
        options.signal?.throwIfAborted()
        check(asset.format === edge.to, 'Unexpected output type.')
        report(1)
        done += edge.cost
      } catch (reason) {
        const message = edge.label + ' · ' + (reason instanceof Error ? reason.message : String(reason))
        report(step, message)
        throw new Error(message, { cause: reason })
      }
    }
    return asset
  }
}
