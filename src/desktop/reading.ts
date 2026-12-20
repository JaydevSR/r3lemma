import { deviceSetting, option, record } from './device'
import { sendModes, type SendMode } from '../conversation/sendKeys'

export const sendMode = deviceSetting<SendMode>('send', 'enter', (raw) => option(raw, sendModes, 'enter'))
export const sizes = [13, 15, 17, 19, 22] as const
export const widths = [560, 720, 900, 1200] as const
export type Reading = { size: (typeof sizes)[number]; width: (typeof widths)[number]; contrast: boolean }
export const reading = deviceSetting<Reading>('reading', { size: 15, width: 720, contrast: false }, (raw) => {
  const data = record(raw)
  return {
    size: option(data.size, sizes, 15),
    width: option(data.width, widths, 720),
    contrast: data.contrast === true,
  }
})
