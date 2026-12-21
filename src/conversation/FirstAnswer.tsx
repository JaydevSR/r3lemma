import { useState } from 'react'
import { Modal } from '../Dialogs'
import { names } from '../model-picker/choices'
import { desktop, type ProviderStatus } from '../platform/desktop'
import type { AccountState } from '../ProviderAccount'
import type { useDestination } from './useDestination'

type Provider = ProviderStatus['provider']

export function FirstAnswer({
  choice,
  hasQuestion,
  open,
  setup,
  close,
}: {
  choice: ReturnType<typeof useDestination>
  hasQuestion: boolean
  open: (action: 'copy' | 'example') => void
  setup: (provider: Provider) => void
  close: () => void
}) {
  const [connecting, connect] = useState(false)
  const [provider, select] = useState<Provider>()
  const [pending, check] = useState(false)
  const [state, account] = useState<AccountState>()
  const current = choice.providers?.find((p) => p.provider === provider)
  const model = choice.choices.find((m) => m.provider === provider)
  const available = current?.installed && current.capable
  const canChoose = provider === 'local' ? !!model : available && state === 'signedIn' && !!model
  async function checkAccount() {
    if (!provider || provider === 'local' || !available || pending) return
    check(true)
    try {
      account(await desktop.providerAccount(provider, 'status'))
    } catch {
      account('unknown')
    } finally {
      check(false)
    }
  }
  return (
    <Modal title="Ways to start" close={close}>
      <div className="dialog-stack first-steps">
        <p>
          Your question and attachments stay here while you decide. Use Save locally in the question box to keep a
          private copy without a model.
        </p>
        <div>
          <button data-focus className="ws-btn" onClick={() => open('example')}>
            Try an example
          </button>
          <p>Correct one measurement in a disposable copy. Nothing is sent or saved.</p>
        </div>
        <div>
          <button className="ws-btn" disabled={!hasQuestion} onClick={() => open('copy')}>
            Use my agent
          </button>
          <p>
            {!hasQuestion && 'Write a question first. '}Review your question and excerpts before copying to the
            system clipboard. You choose where to paste them. Return here and use Paste answer.
          </p>
        </div>
        <div>
          <button className="ws-btn" aria-expanded={connecting} onClick={() => connect(!connecting)}>
            Connect a model
          </button>
          <p>
            Check a provider, choose a model and return to your draft. Send shares the previewed request with that
            destination. Charges may apply.
          </p>
        </div>
        {connecting && (
          <>
            <label className="ws-field">
              Check one provider
              <select
                value={provider ?? ''}
                disabled={pending}
                onChange={(e) => {
                  select((e.target.value as Provider) || undefined)
                  account(undefined)
                }}
              >
                <option value="">Choose a provider</option>
                {(['codex', 'claude', 'local'] as const).map((p) => (
                  <option key={p} value={p}>
                    {names[p]}
                  </option>
                ))}
              </select>
            </label>
            {provider && (
              <>
                <p role="status">
                  {!choice.providers
                    ? 'Checking installation…'
                    : provider === 'local'
                      ? model
                        ? 'Configured on this computer. Server availability is unverified.'
                        : 'Unavailable · Set a local port and refresh the models.'
                      : !available
                        ? 'Unavailable · ' + (current?.note || 'Check the installation.')
                        : pending
                          ? 'Checking sign-in…'
                          : state === 'signedIn'
                            ? model
                              ? 'Ready · Signed in. Confirm the destination before sending.'
                              : 'Signed in · Add or refresh models in settings.'
                            : state === 'signedOut'
                              ? 'Signed out · Open provider settings to sign in.'
                              : state === 'unknown'
                                ? 'Sign-in unavailable. Retry or use your own agent.'
                                : 'Detected · Check sign-in to see whether this CLI is ready.'}
                </p>
                <div className="ws-row">
                  {provider !== 'local' && available && (
                    <button className="ws-btn" disabled={pending} onClick={checkAccount}>
                      Check sign-in
                    </button>
                  )}
                  {canChoose && model && (
                    <button
                      className="ws-btn primary"
                      onClick={() => {
                        choice.select(model.value)
                        close()
                      }}
                    >
                      Choose {model.name}
                    </button>
                  )}
                  <button className="ws-btn" disabled={pending} onClick={() => setup(provider)}>
                    Open {names[provider]} settings
                  </button>
                </div>
              </>
            )}
          </>
        )}
        <div>
          <button className="ws-btn" onClick={close}>
            Back to my question
          </button>
        </div>
      </div>
    </Modal>
  )
}
