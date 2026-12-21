import { createRoot } from 'react-dom/client'
import { installMotion } from './motion'

installMotion()
const mount = createRoot(document.getElementById('root')!)

// Vite eliminates the other host's imports at build time. The desktop has
// no HTTP workspace fallback, and the browser has no native entry points.
async function start() {
  if (import.meta.env.MODE === 'desktop') {
    const { invoke } = await import('@tauri-apps/api/core')
    try {
      const { Desktop } = await import('./Desktop')
      const { installDesktopMenus } = await import('./desktop/menus')
      await installDesktopMenus().catch((error) => console.error('Desktop menus unavailable', error))
      mount.render(<Desktop />)
    } finally {
      // Size the client area after the native menu is installed, before first show.
      await invoke('show_workspace')
    }
  } else {
    const { openBrowser } = await import('./main')
    mount.render(await openBrowser())
  }
}
start().catch((e) =>
  mount.render(
    <main className="startup">
      <h1>Could not load the workspace</h1>
      <p role="alert">{e instanceof Error ? e.message : String(e)}</p>
      <button className="ws-btn" onClick={() => location.reload()}>
        Try again
      </button>
    </main>,
  ),
)
