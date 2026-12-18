import http from 'node:http'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, resolve, extname, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, renameSync, existsSync } from 'node:fs'
import { availableProviders, runJob } from './agents.mjs'

const root = fileURLToPath(new URL('../dist/', import.meta.url))
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}
function load(file, fallback) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback
}
function store(file, data) {
  const temp = file + '.new'
  writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 })
  renameSync(temp, file)
}
async function body(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > 16 * 1024 * 1024) throw Error('Request exceeds 16 MB.')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

export function createApp({
  directory = resolve(process.env.RESEARCH_DATA || '.research-data'),
  execute = runJob,
  providers = availableProviders,
} = {}) {
  mkdirSync(directory, { recursive: true })
  const file = join(directory, 'projects.json'),
    logFile = join(directory, 'last-run.json')
  let data = load(file, { rev: 0, projects: [] }),
    job = load(logFile, null),
    controller
  const server = http.createServer(async (req, res) => {
    const send = (code, value) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(value))
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    res.setHeader('Referrer-Policy', 'no-referrer')
    try {
      const host = req.headers.host,
        port = server.address().port
      if (
        !['127.0.0.1:' + port, 'localhost:' + port].includes(host) ||
        (req.headers.origin && req.headers.origin !== 'http://' + host) ||
        (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
      ) {
        return send(403, { error: 'Use the local workspace address.' })
      }
      const path = req.url.split('?')[0]
      if (path.startsWith('/api/')) {
        if (req.headers['x-research-workspace'] !== '1')
          return send(403, { error: 'Workspace header required.' })
        const route = req.method + ' ' + path
        if (route === 'GET /api/health') return send(200, { app: 'research-workspace' })
        if (route === 'GET /api/projects') return send(200, data)
        if (route === 'GET /api/models') return send(200, await providers())
        if (route === 'GET /api/job') return send(200, job)
        if (route === 'PUT /api/projects') {
          const { rev, projects } = await body(req)
          if (rev !== data.rev)
            return send(409, { error: 'Another tab saved changes. Export your edits before reloading.' })
          if (
            !Array.isArray(projects) ||
            !projects.length ||
            projects.some(
              (p) => !p.id || !Array.isArray(p.items) || !p.items.length || !Array.isArray(p.links),
            )
          )
            return send(400, { error: 'Invalid project data.' })
          const next = { rev: rev + 1, projects }
          if (data.rev) store(file + '.backup', data)
          store(file, next)
          data = next
          return send(200, { rev: data.rev })
        }
        if (route === 'POST /api/job') {
          const { rev, projectId, request } = await body(req)
          if (job?.state === 'working') return send(409, { error: 'A run is already active.' })
          if (data.rev !== rev)
            return send(409, { error: 'The project has changed. Check the latest version before starting.' })
          const project = data.projects.find((p) => p.id === projectId)
          if (!project || !Array.isArray(request?.items) || !request.items.length)
            return send(400, { error: 'Select work to run.' })
          const versions = {}
          for (const input of request.items) {
            const item = project.items.find((n) => n.id === input.id)
            if (!item) return send(400, { error: 'Unknown item.' })
            if (
              request.type === 'batch' &&
              (!input.tasks?.length ||
                input.tasks.some((t) => !item.tasks.some((q) => q.id === t.id && q.selected && !q.done)))
            )
              return send(400, { error: 'Batch selection changed.' })
            if (
              request.type === 'rework' &&
              !item.comments.some((c) => !c.resolved && c.kind === 'instruction')
            )
              return send(400, { error: 'There are no open instructions.' })
            versions[item.id] = item.updated
          }
          const run = {
            id: randomUUID(),
            type: request.type,
            projectId,
            versions,
            state: 'working',
            created: new Date().toISOString(),
            logs: [],
            results: [],
            calls: 0,
          }
          store(logFile, run)
          job = run
          controller = new AbortController()
          const { signal } = controller
          const progress = (message) => {
            run.logs.push(String(message))
            if (run.logs.length > 100) run.logs.shift()
          }
          send(202, run)
          Promise.resolve()
            .then(() => execute(request, { signal, progress }))
            .then((result) => {
              run.results = result.results
              run.calls = result.calls
              run.error = result.error
            })
            .catch((e) => {
              run.error = e.message
            })
            .finally(() => {
              run.state = signal.aborted ? 'cancelled' : run.error ? 'failed' : 'done'
              try {
                store(logFile, run)
              } catch {
                run.error = 'Could not save this run to disk.'
                run.state = 'failed'
              }
            })
          return
        }
        if (route === 'POST /api/cancel') {
          const { id } = await body(req)
          if (job?.id === id && job.state === 'working') controller.abort()
          return send(200, job)
        }
        return send(404, { error: 'Unknown operation.' })
      }
      const asset = resolve(root, '.' + (path === '/' ? '/index.html' : path))
      const type = mime[extname(asset)]
      if (req.method !== 'GET' || !asset.startsWith(resolve(root) + sep) || !type || !existsSync(asset))
        return send(404, { error: 'Build the app first with npm run build.' })
      res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' })
      res.end(readFileSync(asset))
    } catch (error) {
      if (!res.headersSent) send(400, { error: error.message })
    }
  })
  server.once('listening', () => {
    if (job?.state === 'working') {
      job = {
        ...job,
        state: 'failed',
        error: 'The server stopped during this run. Check the last completed step before retrying.',
      }
      store(logFile, job)
    }
  })
  server.on('close', () => controller?.abort())
  return server
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = createApp()
  const port = Number(process.env.PORT || 4317)
  const home = (p) => 'http://127.0.0.1:' + p + '/'
  const show = (p) => {
    console.log('Research workspace at ' + home(p))
    if (process.argv.includes('--open') && process.platform === 'win32')
      execFile('explorer.exe', [home(p)], { windowsHide: true }, () => {})
  }
  app.on('error', async (error) => {
    if (error.code === 'EADDRINUSE' && process.argv.includes('--open')) {
      try {
        const check = await fetch(home(port) + 'api/health', {
          headers: { 'X-Research-Workspace': '1' },
          redirect: 'error',
          signal: AbortSignal.timeout(1500),
        })
        if (check.ok && (await check.json()).app === 'research-workspace') return show(port)
      } catch {
        /* Give the port conflict message below. */
      }
    }
    if (error.code === 'EADDRINUSE')
      console.error('Port ' + port + ' is in use. If the workspace is already running, open ' + home(port))
    else console.error(error.message)
    process.exitCode = 1
  })
  app.listen(port, '127.0.0.1', () => {
    show(app.address().port)
    console.log('Keep this process running while you work. Press Ctrl+C here to stop it.')
  })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close())
}
