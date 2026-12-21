import { deviceSetting, option } from './device'
import { sendModes, type SendMode } from '../conversation/sendKeys'
import { readingDefaults, parseReading } from '../preferences'
export { sizes, widths, type Reading } from '../preferences'

export const sendMode = deviceSetting<SendMode>('send', 'enter', (raw) => option(raw, sendModes, 'enter'))
export const reading = deviceSetting('reading', readingDefaults, parseReading)
