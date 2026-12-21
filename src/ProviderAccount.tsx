// Adapted from T3 Code's ProviderAuthenticationSection.tsx.
// Copyright (c) 2026 T3 Tools Inc. See THIRD_PARTY_NOTICES.md for the MIT license.
import { useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { desktop } from './platform/desktop'
import { names, publishProviders } from './model-picker/choices'

type Action = Parameters<typeof desktop.providerAccount>[1]
export type AccountState = Awaited<ReturnType<typeof desktop.providerAccount>>
export type AccountProvider = Parameters<typeof desktop.providerAccount>[0]

const descriptions: Record<AccountState, string> = {
  signedIn: 'Signed in',
  signedOut: 'Signed out',
  unknown: 'Sign-in unavailable',
}
const progress: Record<Action, string> = {
  status: 'Checking sign-in…',
  login: 'Finish signing in through the CLI window or browser.',
  logout: 'Signing out…',
  cancel: 'Canceling sign-in…',
}

import { Limits } from './Usage'
export function ProviderAccount({
  provider,
  status,
  onChange,
  onPending,
  catalogUnavailable,
}: {
  provider: AccountProvider
  status?: AccountState
  onChange: (status?: AccountState) => void
  onPending: (busy: boolean) => void
  catalogUnavailable: () => void
}) {
  const [confirming, setConfirm] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<Action>()
  const pendingRef = useRef<{ action: Action; canceling: boolean } | undefined>(undefined)
  const nextAction = useRef<HTMLButtonElement>(null)
  const restore = useRef(false)
  const cancel = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!restore.current) return
    if (pending === 'login') {
      cancel.current?.focus()
    } else if (!pending && !confirming) {
      restore.current = false
      if (document.activeElement === document.body || document.activeElement?.matches('dialog'))
        nextAction.current?.focus()
    }
  }, [pending, confirming])
  const signedIn = status === 'signedIn'
  const confirm = confirming && signedIn
  const active = pending === 'login' || pending === 'cancel'
  const accountDescription = pending ? progress[pending] : status ? descriptions[status] : 'Sign-in not checked'

  async function run(action: Action) {
    const current = pendingRef.current
    if (action === 'cancel') {
      if (current?.action !== 'login' || current.canceling) return
      // The cancel command only signals the CLI. Keep the dialog busy until
      // the original login finishes and releases the shared account lock.
      current.canceling = true
      setPending('cancel')
      try {
        await desktop.providerAccount(provider, action)
      } catch (reason) {
        if (pendingRef.current === current) {
          current.canceling = false
          setPending('login')
          setError(String(reason))
        }
      }
      return
    }
    if (current) return
    const request = { action, canceling: false }
    pendingRef.current = request
    restore.current = true
    setPending(action)
    onPending(true)
    setConfirm(false)
    setError('')
    try {
      const result = await desktop.providerAccount(provider, action)
      onChange(request.canceling ? undefined : result)
    } catch (reason) {
      onChange(undefined)
      if (!request.canceling) setError(String(reason))
    } finally {
      if (action === 'login' || action === 'logout') {
        // The driver invalidates the previous account's models even if a
        // login is interrupted. Reload its new snapshot before re-enabling edits.
        await desktop.providers().then(publishProviders, () => {
          catalogUnavailable()
          setError('Refresh providers to reload the model list for this account.')
        })
      }
      pendingRef.current = undefined
      setPending(undefined)
      onPending(false)
    }
  }

  return (
    <section className="catalog-account">
      {provider === 'codex' ? (
        <Limits key={String(status) + String(!!pending)} signedIn={signedIn && !pending} />
      ) : (
        <small>Account limits unavailable through this CLI.</small>
      )}
      <div className="catalog-toolbar">
        <h3>Account</h3>
        <span role="status" data-signed-in={signedIn && !pending}>
          {accountDescription}
        </span>
        {!confirm && (
          <div className="catalog-auth-actions">
            {pending && <LoaderCircle className="spin" size={14} />}
            {active ? (
              <button
                type="button"
                className="ws-btn catalog-button"
                ref={cancel}
                disabled={pending === 'cancel'}
                onClick={() => run('cancel')}
              >
                Cancel sign-in
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="ws-btn quiet catalog-ghost"
                  disabled={!!pending}
                  ref={nextAction}
                  onClick={() => run('status')}
                >
                  Check sign-in
                </button>
                {signedIn ? (
                  <button
                    type="button"
                    className="ws-btn catalog-button"
                    disabled={!!pending}
                    onClick={() => {
                      restore.current = true
                      setConfirm(true)
                    }}
                  >
                    Sign out
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ws-btn catalog-button"
                    disabled={!!pending}
                    onClick={() => run('login')}
                  >
                    Sign in
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {confirm ? (
        <div
          onKeyDown={(event) => {
            if (
              event.key === 'Escape' &&
              !event.repeat &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              event.preventDefault()
              event.stopPropagation()
              setConfirm(false)
            }
          }}
        >
          <p>
            Sign out of {names[provider]} on this computer? Other apps sharing this CLI sign-in may lose access.
          </p>
          <div className="catalog-inline">
            <button type="button" autoFocus className="ws-btn catalog-button" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="ws-btn danger catalog-button catalog-danger"
              onClick={() => run('logout')}
            >
              Confirm sign-out
            </button>
          </div>
        </div>
      ) : (
        !active && <p>Uses your CLI sign-in. Model access and quota are unverified.</p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
