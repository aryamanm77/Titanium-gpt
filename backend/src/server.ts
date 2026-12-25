import express, { type Request, type Response, type NextFunction } from 'express'
import multer from 'multer'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { randomBytes, randomUUID } from 'node:crypto'
import { fork, type ChildProcess } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, rm, readdir, lstat, statfs } from 'node:fs/promises'
import { z } from 'zod'
import { catalog, graph } from './engine/converters/index.js'
import type { JobState } from './engine/types.js'
import { schema, type Plan, type Work, type WorkerEvent } from './validation.js'

const env = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    JOB_TTL_SECONDS: z.coerce.number().int().min(5).max(86400).default(900),
    JOB_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(3600).default(300),
    MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(256).default(128),
    JOB_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  })
  .parse(process.env)
const limit = env.MAX_UPLOAD_MB * 1024 ** 2,
  ttl = env.JOB_TTL_SECONDS * 1000
const root = '/tmp/titanium-jobs'
const frontend = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
await mkdir(root, { recursive: true, mode: 0o700 })
const rootStat = await lstat(root)
if (!rootStat.isDirectory() || rootStat.uid !== process.getuid?.() || rootStat.mode & 0o077)
  throw new Error('Expected a private job root owned by this service.')
// One instance owns this ephemeral root. Remove leftovers after a crash.
for (const d of await readdir(root))
  if (/^[a-f0-9-]{36}$/.test(d)) await rm(join(root, d), { recursive: true, force: true })

interface Job {
  id: string
  token: string
  dir: string
  plan: Plan
  state: JobState
  expires: number
  listeners: Set<Response>
  events: string[]
  paths: string[]
  work?: Work
  child?: ChildProcess
  upload?: Request
  downloads: number
}
const jobs = new Map<string, Job>()
const queue: Job[] = []
let active = 0,
  closing = false
function emit(job: Job, state: JobState) {
  if (!jobs.has(job.id)) return
  job.state = state
  const finish = ['ready', 'failed'].includes(state.phase)
  if (finish) job.expires = Date.now() + ttl
  const message = 'data: ' + JSON.stringify(state) + '\n\n'
  job.events.push(message)
  if (job.events.length > 128) job.events.shift()
  for (const client of job.listeners) {
    if (!client.write(message) || finish) client.end()
  }
  if (finish) job.listeners.clear()
}
function stop(job: Job) {
  const pid = job.child?.pid
  if (pid)
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      job.child?.kill('SIGKILL')
    }
}
async function remove(job: Job) {
  if (!jobs.delete(job.id)) return
  stop(job)
  job.upload?.destroy()
  for (const client of job.listeners) client.end()
  const i = queue.indexOf(job)
  if (i >= 0) queue.splice(i, 1)
  await rm(job.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() =>
    console.error('Temporary directory cleanup failed'),
  )
}
function fail(job: Job, error: string) {
  if (!jobs.has(job.id) || job.state.phase === 'failed') return
  emit(job, { ...job.state, phase: 'failed', error })
  stop(job)
  void rm(job.dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
}
function drain() {
  while (!closing && active < env.JOB_CONCURRENCY && queue.length) {
    const job = queue.shift()!
    if (!jobs.has(job.id) || !job.work) continue
    active++
    emit(job, { phase: 'converting', index: 0, file: 0, progress: 0, label: 'Validating input' })
    const child = (job.child = fork(new URL('./worker.js', import.meta.url), [], {
      cwd: job.dir,
      detached: true,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      env: {
        PATH: process.env.PATH,
        HOME: job.dir,
        TMPDIR: job.dir,
        LANG: 'C.UTF-8',
        CHROMIUM_PATH: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
        TZ: 'UTC',
        UV_THREADPOOL_SIZE: '2',
        NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
        TITANIUM_EGRESS_PROXY: process.env.TITANIUM_EGRESS_PROXY,
      },
      execArgv: ['--max-old-space-size=384'],
    }))
    const timeout = setTimeout(
      () => fail(job, 'Conversion time limit exceeded.'),
      env.JOB_TIMEOUT_SECONDS * 1000,
    )
    child.on('message', (event: WorkerEvent) => {
      if (!jobs.has(job.id) || job.state.phase !== 'converting') return
      const { paths, ...state } = event
      if (state.phase === 'failed') return fail(job, state.error || 'Conversion failed.')
      if (paths) job.paths = paths
      emit(job, state)
    })
    child.on('error', () => fail(job, 'Could not start worker.'))
    child.once('close', () => {
      clearTimeout(timeout)
      job.child = undefined
      active--
      if (job.state.phase === 'converting') fail(job, 'Worker stopped. Try a smaller input.')
      drain()
    })
    child.send(job.work, (err) => {
      if (err) fail(job, 'Could not start conversion.')
    })
    job.work = undefined
  }
}
const timer = setInterval(
  () => {
    for (const job of jobs.values()) {
      if (job.expires < Date.now() && !job.downloads && job.state.phase !== 'converting')
        void remove(job)
      else for (const client of job.listeners) client.write(': keepalive\n\n')
    }
  },
  Math.min(ttl, 10000),
)
timer.unref()

const app = express()
app.disable('x-powered-by')
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: { 'img-src': ["'self'", 'blob:', 'data:'], 'upgrade-insecure-requests': null },
    },
    strictTransportSecurity: false,
  }),
)
app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.get('/api/health', (_req, res) => res.json({ ok: !closing }))
app.get('/api/catalog', (_req, res) =>
  res.json({ ...catalog, maxUpload: limit, ttlSeconds: ttl / 1000 }),
)
// Throttle new work only. A client with an accepted job must always be
// able to retrieve it or delete it, even during a burst of submissions.
app.post(
  '/api/jobs',
  rateLimit({
    windowMs: 60000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many jobs. Try again in a minute.' },
  }),
)
app.post('/api/jobs', express.json({ limit: '16kb' }), async (req, res) => {
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Invalid source, route, batch or options.' })
  if (closing || jobs.size >= 64 || queue.length >= 12)
    return res.status(503).json({ error: 'Job queue is full. Try again shortly.' })
  const id = randomUUID(),
    token = randomBytes(32).toString('base64url')
  const dir = join(root, id),
    plan = parsed.data
  await mkdir(dir, { mode: 0o700 })
  const job: Job = {
    id,
    token,
    dir,
    plan,
    expires: Date.now() + ttl,
    downloads: 0,
    paths: [],
    listeners: new Set(),
    events: [],
    state: { phase: 'uploading', index: 0, progress: 0, file: 0 },
  }
  jobs.set(id, job)
  emit(job, job.state)
  res
    .status(201)
    .json({
      id,
      token,
      paths: plan.sources.map((f) => graph.plan(f, plan.to, plan.via)),
      ttlSeconds: ttl / 1000,
    })
})
const api = express.Router()
app.use(
  '/api/jobs/:id',
  (req, res, next) => {
    const job = jobs.get(String(req.params.id))
    if (job && job.expires <= Date.now() && !job.downloads && job.state.phase !== 'converting') {
      void remove(job)
      return res.status(404).json({ error: 'Job expired.' })
    }
    if (!job || req.headers.authorization !== 'Bearer ' + job.token)
      return res.status(404).json({ error: 'Job missing or expired.' })
    res.locals.job = job
    next()
  },
  api,
)
api.get('/', (_req, res) => res.json(res.locals.job.state))
api.delete('/', async (_req, res) => {
  await remove(res.locals.job)
  res.sendStatus(204)
})
api.get('/events', (req, res) => {
  const j: Job = res.locals.job
  if (j.listeners.size >= 4) return res.sendStatus(429)
  res.set({
    'Content-Type': 'text/event-stream',
    'X-Accel-Buffering': 'no',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  })
  res.flushHeaders()
  for (const event of j.events) res.write(event)
  if (['ready', 'failed'].includes(j.state.phase)) return res.end()
  j.listeners.add(res)
  res.once('close', () => j.listeners.delete(res))
})
api.post('/files', async (req, res) => {
  const job: Job = res.locals.job
  if (job.state.phase !== 'uploading' || job.upload) return res.sendStatus(409)
  const total = Number(req.headers['content-length'])
  if (!req.is('multipart/form-data') || !Number.isSafeInteger(total) || total <= 0)
    return res.status(400).json({ error: 'Multipart upload with Content-Length required.' })
  if (total > limit + 65536)
    return res.status(413).json({ error: 'Upload exceeds the configured limit.' })
  job.upload = req
  const disk = await statfs(root)
  if (disk.bavail * disk.bsize < total + 64 * 1024 ** 2) {
    job.upload = undefined
    return res.status(503).json({ error: 'Temporary storage is full.' })
  }
  const upload = multer({
    dest: job.dir,
    limits: {
      fileSize: limit,
      files: job.plan.sources.length,
      fields: 0,
      parts: job.plan.sources.length + 1,
      fieldNameSize: 32,
    },
  }).array('files', job.plan.sources.length)
  let received = 0
  req.once('aborted', () => void remove(job))
  req.on('data', (chunk) => {
    received += chunk.length
    if (received / total - job.state.progress > 0.025)
      emit(job, { ...job.state, progress: received / total })
  })
  upload(req, res, (err: unknown) => {
    job.upload = undefined
    if (!jobs.has(job.id)) return
    const files = req.files as Express.Multer.File[] | undefined
    if (
      err ||
      files?.length !== job.plan.sources.length ||
      files.reduce((n, f) => n + f.size, 0) > limit
    ) {
      const message = 'Check the upload size and file count.'
      fail(job, message)
      return res
        .status(err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE' ? 413 : 400)
        .json({ error: message })
    }
    job.work = {
      plan: job.plan,
      files: files.map((f) => ({
        path: f.path,
        name: Buffer.from(f.originalname, 'latin1').toString('utf8'),
        mime: f.mimetype,
      })),
    }
    emit(job, { phase: 'queued', file: 0, index: 0, progress: 0 })
    queue.push(job)
    res.status(202).json(job.state)
    drain()
  })
})
api.get('/download/:index', (req, res) => {
  const j: Job = res.locals.job
  const i = Number(req.params.index),
    item = j.state.outputs?.[i]
  if (j.state.phase !== 'ready' || !Number.isSafeInteger(i) || !item) return res.sendStatus(404)
  const path = resolve(j.dir, j.paths[i])
  if (path !== join(j.dir, 'results', String(i))) return res.sendStatus(404)
  j.downloads++
  res.once('close', () => {
    j.downloads--
  })
  res.attachment(item.name)
  res.set({
    'Content-Type': 'application/octet-stream',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store',
  })
  res.sendFile(path, { cacheControl: false, lastModified: false, acceptRanges: true })
})
app.use('/api', (_req, res) => res.status(404).json({ error: 'Unknown API endpoint.' }))
app.use(express.static(frontend, { index: 'index.html' }))
app.use((err: { status?: number }, _req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) return next(err)
  res.status(err.status || 500).json({ error: 'The server could not complete this request.' })
})
const server = app.listen(env.PORT, '0.0.0.0', () => console.log('TITANIUM listening on ' + env.PORT))
server.requestTimeout = 180000
server.headersTimeout = 15000
async function shutdown() {
  if (closing) return
  closing = true
  clearInterval(timer)
  server.close()
  await Promise.all([...jobs.values()].map(remove))
  server.closeAllConnections()
}
process.once('SIGTERM', shutdown)
process.once('SIGINT', shutdown)
