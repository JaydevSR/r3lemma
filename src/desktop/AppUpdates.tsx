import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Download, LoaderCircle, RefreshCw } from 'lucide-react'
import { Modal } from '../Dialogs'
import { desktop, type AppUpdate } from '../platform/desktop'
import { deviceSetting } from './device'
import { unsaved, writing } from './Dismissal'

const automatic = deviceSetting('automaticUpdates', true, (value) => value !== false)
type Work = { busy: boolean; running: boolean; comparing: boolean; dirty: boolean }
type Phase = 'idle' | 'checking' | 'downloading' | 'ready' | 'installing'

function restartBlock(work: Work) {
  if (work.running) return 'Finish or stop the active run before updating.'
  if (work.comparing) return 'Finish or cancel the comparison before updating.'
  if (work.busy || writing()) return 'Wait for the current operation to finish before updating.'
  if (work.dirty || unsaved()) return 'Save or discard unsaved changes and drafts in all projects before updating.'
  return ''
}

export function useAppUpdates(work: Work) {
  const enabled = automatic.useValue()
  const [visible, show] = useState(false)
  const [result, setResult] = useState<AppUpdate>()
  const [phase, setPhase] = useState<Phase>('idle')
  const [percent, report] = useState(0)
  const [error, fail] = useState('')
  const [warning, warn] = useState('')
  const [blocked, block] = useState('')
  const current = useRef(work)
  current.current = work
  const working = useRef(false)
  const deferred = useRef(false)
  const installing = useRef(false)
  const release = result?.available

  // Some editors track writes locally. Follow the same markers as native close.
  useLayoutEffect(() => {
    if (!visible || !release) return
    const refresh = () => block(restartBlock(current.current))
    const observer = new MutationObserver(refresh)
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-unsaved', 'data-unsubmitted', 'data-busy'],
      childList: true,
      subtree: true,
    })
    refresh()
    return () => observer.disconnect()
  }, [visible, release, work.busy, work.running, work.comparing, work.dirty])

  async function check() {
    if (working.current) return
    working.current = true
    setPhase('checking')
    fail('')
    try {
      setResult(await desktop.checkUpdate())
    } catch (e) {
      setResult(undefined)
      fail(e instanceof Error ? e.message : String(e))
    } finally {
      working.current = false
      setPhase('idle')
    }
  }
  const checkInBackground = useEffectEvent(() => {
    if (!visible && phase === 'idle' && !result?.unavailable) void check()
  })
  useEffect(() => {
    if (!enabled) return
    checkInBackground()
    const timer = window.setInterval(checkInBackground, 24 * 60 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [enabled])

  function open() {
    show(true)
    if (phase === 'idle' && !result?.unavailable) void check()
  }
  function close() {
    if (installing.current) return
    // Reopening the dialog during a download must never restore restart consent.
    deferred.current = true
    show(false)
  }
  async function update() {
    if (!release || working.current || restartBlock(current.current)) return
    working.current = true
    deferred.current = false
    fail('')
    try {
      if (phase !== 'ready') {
        setPhase('downloading')
        report(0)
        await desktop.downloadUpdate(release.version, report)
        setPhase('ready')
      }
      if (deferred.current || restartBlock(current.current)) return
      installing.current = true
      setPhase('installing')
      await desktop.installUpdate(release.version)
    } catch (e) {
      setPhase(installing.current ? 'ready' : 'idle')
      installing.current = false
      fail(e instanceof Error ? e.message : String(e))
    } finally {
      working.current = false
    }
  }

  const downloading = phase === 'downloading'
  const ready = phase === 'ready'
  const applying = phase === 'installing'
  const checking = phase === 'checking'
  const notice = release && (
    <span role="status">
      <button
        type="button"
        className="update-notice"
        title={'r3lemma ' + release.version + (ready ? ' is ready to install' : ' is available')}
        onClick={() => show(true)}
      >
        {downloading ? <LoaderCircle className="spin" /> : ready ? <RefreshCw /> : <Download />}
        <span>{downloading ? 'Downloading…' : ready ? 'Restart to update' : 'Update available'}</span>
      </button>
    </span>
  )
  const dialog = visible && (
    <Modal title="App updates" close={applying ? undefined : close}>
      <div className="dialog-stack app-updates">
        {result && <small>Installed version · r3lemma {result.current}</small>}
        <div role="status">
          {checking ? (
            <p>Checking GitHub for updates…</p>
          ) : applying ? (
            <p>Installing r3lemma {release?.version} and restarting…</p>
          ) : downloading ? (
            <>
              <p>{percent === 100 ? 'Verifying the update…' : 'Downloading r3lemma ' + release?.version + '…'}</p>
              <progress max={100} value={percent || undefined} aria-label="Update download" />
              <p>
                {deferred.current
                  ? 'You can restart when the download finishes.'
                  : 'Choose Keep working to finish the download in the background and restart later.'}
              </p>
            </>
          ) : release ? (
            <>
              <strong>r3lemma {release.version} is {ready ? 'ready to install' : 'available'}</strong>
              {release.notes && (
                <p className="update-notes" tabIndex={0}>
                  {release.notes}
                </p>
              )}
              <p>{blocked || 'r3lemma will restart automatically after installation.'}</p>
            </>
          ) : result ? (
            <p>{result.unavailable || 'r3lemma is up to date.'}</p>
          ) : null}
        </div>
        {error && <p role="alert">{error}</p>}
        {!applying && !result?.unavailable && (
          <label className="ws-choice">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => warn(automatic.save(e.target.checked))}
            />
            Check automatically at startup and once a day
          </label>
        )}
        {warning && <p role="alert">{warning}</p>}
        {!applying && (
          <div className="ws-actions">
            {!checking && !downloading && !result?.unavailable && (!ready || error) && (
              <button className="ws-btn" onClick={check}>
                Check again
              </button>
            )}
            <button className="ws-btn" onClick={close} data-focus>
              {downloading ? 'Keep working' : release ? 'Later' : 'Close'}
            </button>
            {release && !checking && !downloading && (
              <button className="ws-btn primary" disabled={!!blocked} onClick={update}>
                {ready ? 'Restart to update' : 'Update and restart'}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
  return { notice, dialog, open, installing }
}
