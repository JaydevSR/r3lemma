import { useEffect, useRef, useState } from 'react'
import { deviceSetting, record } from './device'
import { eventText, RunEvents, type RunEvent } from './runEvents'
import type { Activity } from '../Simulation'
import type { ResumeTarget } from '../conversation/types'
import { modalOpen, presenting } from './menus'

type Alerts = { success: boolean; desktop: boolean; sound: boolean }
const alerts = deviceSetting<Alerts>('alerts', { success: false, desktop: false, sound: false }, (raw) => {
  const v = record(raw)
  return { success: v.success === true, desktop: v.desktop === true, sound: v.sound === true }
})
function available() {
  return (
    window.isSecureContext &&
    typeof Notification === 'function' &&
    typeof Notification.requestPermission === 'function'
  )
}
let audio: AudioContext | undefined
async function sound() {
  if (!audio || audio.state === 'closed') audio = new AudioContext()
  if (audio.state === 'suspended') await audio.resume()
  if (presenting()) return
  if (audio.state !== 'running') throw new Error('Audio unavailable')
  const oscillator = audio.createOscillator(),
    gain = audio.createGain()
  const t = audio.currentTime
  oscillator.frequency.value = 620
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(0.035, t + 0.016)
  gain.gain.linearRampToValueAtTime(0, t + 0.17)
  oscillator.connect(gain).connect(audio.destination)
  oscillator.start(t)
  oscillator.stop(t + 0.18)
}

export function useRunAlerts(activity: Activity, open: (target: ResumeTarget) => void, blocked: boolean) {
  const [events] = useState(() => new RunEvents())
  const route = useRef({ open, blocked })
  route.current = { open, blocked }
  const [last, remember] = useState<RunEvent>()
  const notices = useRef(new Set<Notification>())
  useEffect(() => {
    const clear = () => {
      for (const notification of notices.current) {
        notification.onclick = null
        notification.close()
      }
      notices.current.clear()
    }
    window.addEventListener('presentation-start', clear)
    return () => {
      window.removeEventListener('presentation-start', clear)
      clear()
    }
  }, [])
  useEffect(() => {
    const event = events.take(activity.latest, activity.error ?? '')
    if (!event) return
    const prefs = alerts.current()
    if (event.kind === 'complete' && !prefs.success) return
    if (presenting()) return
    remember(event)
    if (prefs.sound && typeof AudioContext === 'function') void sound().catch(() => {})
    if (!prefs.desktop || !available() || Notification.permission !== 'granted') return
    try {
      const notification = new Notification('r3lemma', { body: eventText[event.kind], silent: true })
      notices.current.add(notification)
      notification.onclose = () => notices.current.delete(notification)
      notification.onclick = () => {
        notification.close()
        if (
          !presenting() &&
          !route.current.blocked &&
          !modalOpen() &&
          !document.querySelector('[data-unsaved=true]')
        )
          route.current.open({ project: event.project, run: event.run })
      }
    } catch {
      /* The status bar remains available on hosts that revoke access. */
    }
  }, [activity.latest, activity.error, events])
  return last
}

export function AlertSettings() {
  const prefs = alerts.useValue()
  const [message, tell] = useState('')
  const [busy, wait] = useState(false)
  const desktop = available()
  const playable = typeof AudioContext === 'function'
  const save = (change: Partial<Alerts>) => tell(alerts.save({ ...alerts.current(), ...change }))
  async function enable() {
    wait(true)
    try {
      const result = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
      if (result === 'granted') save({ desktop: true })
      else tell('Desktop notifications were not allowed. Run status remains available here.')
    } catch {
      tell('Desktop notifications are unavailable here. Use the work status in the footer.')
    } finally {
      wait(false)
    }
  }
  async function testSound() {
    wait(true)
    try {
      await sound()
      save({ sound: true })
    } catch {
      tell('Sound unavailable. Run status remains available here.')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="dialog-stack">
      <p>
        Attention includes plans waiting for approval, changed inputs, failures and local save problems. Completed
        runs are announced only after saving. Stopped runs stay in history.
      </p>
      <label className="ws-field">
        Events
        <select
          data-pref
          aria-label="Alert events"
          value={prefs.success ? 'all' : 'attention'}
          onChange={(e) => save({ success: e.target.value === 'all' })}
        >
          <option value="attention">Attention only</option>
          <option value="all">All completed runs and attention</option>
        </select>
      </label>
      <small>
        Turning on sound plays a short test. Desktop permission is requested only when you enable notifications.
        Messages use generic text without your questions or project names. The footer always shows the current
        status.
      </small>
      <label className="ws-choice">
        <input
          type="checkbox"
          disabled={busy || !playable}
          checked={prefs.sound && playable}
          onChange={(e) => (e.target.checked ? void testSound() : save({ sound: false }))}
        />
        Sound
      </label>
      {!playable && <p>This host has no supported audio output.</p>}
      <label className="ws-choice">
        <input
          type="checkbox"
          disabled={busy || !desktop || Notification.permission === 'denied'}
          checked={prefs.desktop && desktop && Notification.permission === 'granted'}
          onChange={(e) => (e.target.checked ? void enable() : save({ desktop: false }))}
        />
        Desktop notifications
      </label>
      {!desktop ? (
        <p>This host does not offer desktop notifications.</p>
      ) : (
        Notification.permission === 'denied' && <p>Permission is denied. Run status stays in the app.</p>
      )}
      <p role="status">{message}</p>
    </div>
  )
}
