import { applyAppearance, browserTheme, previous, readDevice, readDisplay } from './preferences'

if (import.meta.env.MODE === 'desktop') {
  const { theme, contrast } = readDevice('display', previous(), readDisplay)
  const dark = matchMedia('(prefers-color-scheme: dark)').matches
  applyAppearance(theme === 'system' ? (dark ? 'dark' : 'light') : theme, contrast)
} else {
  applyAppearance(browserTheme(), false)
}
