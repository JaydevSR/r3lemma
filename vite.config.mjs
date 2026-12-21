import { buildSync } from 'esbuild'

// A tiny, same-origin classic script runs before the first paint, independent
// of the React module graph. Keep the existing CSP and the shared parser.
const appearance = (mode) =>
  buildSync({
    entryPoints: ['src/boot.ts'],
    bundle: true,
    define: { 'import.meta.env.MODE': JSON.stringify(mode) },
    minify: true,
    write: false,
    target: 'es2022',
  }).outputFiles[0].text

export default ({ mode }) => ({
  build: { outDir: mode === 'desktop' ? 'src-tauri/target/webview' : 'dist' },
  plugins: [
    {
      name: 'workspace-boundaries',
      generateBundle(_, bundle) {
        const excluded =
          mode === 'desktop'
            ? /\/src\/(main\.tsx|browser\.css|AgentForms\.tsx|BrowserStatus\.tsx|platform\/http\.ts)$/
            : /\/(src\/(Desktop\.tsx|desktop\/|platform\/desktop\.ts)|node_modules\/@tauri-apps\/)/
        for (const item of Object.values(bundle)) {
          if (item.type !== 'chunk') continue
          for (const source of Object.keys(item.modules)) {
            const id = source.replaceAll('\\', '/')
            if (excluded.test(id) || /\/(exploration\/lapis|scripts\/walkthrough|\.scratch|tests)\//.test(id))
              this.error('Unexpected module in the ' + mode + ' build: ' + id)
          }
        }
      },
    },
    {
      name: 'workspace-appearance',
      configureServer(server) {
        server.middlewares.use('/appearance.js', (_, res) => {
          res.setHeader('Content-Type', 'text/javascript')
          res.end(appearance(mode))
        })
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'appearance.js', source: appearance(mode) })
      },
      transformIndexHtml() {
        return [{ tag: 'script', attrs: { src: '/appearance.js' }, injectTo: 'head-prepend' }]
      },
    },
  ],
})
