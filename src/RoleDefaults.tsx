import { useEffect, useRef, useState } from 'react'
import { desktop, type Defaults, type ProviderStatus } from './platform/desktop'
import { missingDefault } from './model-picker/choices'
import { ProviderChoice, destination, choiceError } from './ProviderChoice'

const labels = {
  default: 'All roles',
  initialization: 'Project initialization',
  orchestration: 'Orchestration',
  investigation: 'Investigation',
  literature: 'Literature synthesis',
  review: 'Independent review',
  editing: 'Routine editing',
}
export function RoleDefaults({
  project,
  providers,
  expanded = false,
  disabled = false,
}: {
  project?: { id: string; title: string }
  providers: ProviderStatus[]
  expanded?: boolean
  disabled?: boolean
}) {
  const [saved, load] = useState<Defaults>()
  const [local, setLocal] = useState(false)
  const [role, setRole] = useState('default')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  const [revision, retry] = useState(0)
  const writing = useRef(false)
  useEffect(() => {
    let live = true
    load(undefined)
    fail('')
    desktop.defaults(project?.id).then(
      (values) => {
        if (live) load(values)
      },
      (reason) => {
        if (live) fail(String(reason))
      },
    )
    return () => {
      live = false
    }
  }, [project?.id, revision])
  const scope = local ? 'project' : 'personal'
  const current = saved?.[scope][role]
  const inherited = [
    ...(local && role !== 'default' ? [[saved?.project.default, 'Project · All roles']] : []),
    ...(local ? [[saved?.personal[role], 'This computer · ' + labels[role as keyof typeof labels]]] : []),
    ...(role !== 'default' ? [[saved?.personal.default, 'This computer · All roles']] : []),
    ['Simulation', 'Built-in'],
  ].find(([model]) => !!model)!
  const model = current || inherited[0]!
  const origin = current ? (local ? 'Project override' : 'Saved on this computer') : 'Inherited · ' + inherited[1]
  const problem = model !== 'Simulation' && (missingDefault(model, providers) || choiceError(model, providers))
  async function change(choice: string | null) {
    if (writing.current || !saved || disabled) return
    writing.current = true
    wait(true)
    fail('')
    try {
      const next = choice === 'Sim Default' ? 'Simulation' : choice
      await desktop.setRole(local ? project!.id : '', role, next)
      const roles = { ...saved[scope] }
      if (next) roles[role] = next
      else delete roles[role]
      load({ ...saved, [scope]: roles })
    } catch (e) {
      fail(String(e))
    } finally {
      writing.current = false
      wait(false)
    }
  }
  return (
    <details className="role-defaults" open={expanded || undefined}>
      <summary>Model defaults</summary>
      <div className="ws-disclosure">
        <fieldset disabled={disabled || busy || !saved} className="dialog-stack">
          <div className="setting-fields">
            <label className="ws-field">
              Default scope
              <select
                aria-label="Default scope"
                value={scope}
                onChange={(e) => {
                  setLocal(e.target.value === 'project')
                  setRole('default')
                  fail('')
                }}
              >
                <option value="personal">This computer</option>
                {project && <option value="project">Project · {project.title}</option>}
              </select>
            </label>
            <label className="ws-field">
              Research role
              <select
                aria-label="Research role"
                value={role}
                onChange={(e) => {
                  setRole(e.target.value)
                  fail('')
                }}
              >
                {Object.entries(labels)
                  .filter(([id]) => !local || id !== 'initialization')
                  .map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <div className="ws-row">
            <ProviderChoice
              label="Default"
              providers={providers}
              origin={origin}
              value={model === 'Simulation' ? 'Sim Default' : model}
              simulated={['Sim Default']}
              onChange={change}
            />
            <button
              type="button"
              className="ws-btn"
              disabled={!current}
              title="Remove this override and use the inherited default"
              onClick={() => change(null)}
            >
              Reset default
            </button>
          </div>
          <div className="role-effective" role="status">
            {!saved ? (
              error ? (
                'Defaults unavailable.'
              ) : (
                'Loading defaults…'
              )
            ) : disabled ? (
              'Waiting for updated account information…'
            ) : busy ? (
              'Saving default…'
            ) : (
              <>
                <strong>{origin}</strong>
                <span>{model === 'Simulation' ? 'Simulation' : destination(model)}</span>
                {problem && <span className="default-issue">{problem}</span>}
                {current && (
                  <small>
                    Reset uses {inherited[0] === 'Simulation' ? 'Simulation' : destination(inherited[0]!)} ·{' '}
                    {inherited[1]}
                  </small>
                )}
              </>
            )}
          </div>
          <small>Changes are saved on this computer. Selecting a model does not sign in or start a request.</small>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {error && !saved && (
          <button className="ws-btn" onClick={() => retry((n) => n + 1)}>
            Reload defaults
          </button>
        )}
      </div>
    </details>
  )
}
