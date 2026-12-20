import { useEffect, useState } from 'react'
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
}: {
  project?: { id: string; title: string }
  providers: ProviderStatus[]
  expanded?: boolean
}) {
  const [saved, load] = useState<Defaults>()
  const [local, setLocal] = useState(false)
  const [role, setRole] = useState('default')
  const [error, fail] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    desktop.defaults(project?.id).then(load, (e) => fail(String(e)))
  }, [project?.id])
  const scope = local ? 'project' : 'personal'
  const current = saved?.[scope][role]
  const fallback =
    (local && (saved?.project.default || saved?.personal[role])) || saved?.personal.default || 'Simulation'
  const model = current || fallback
  async function change(choice: string | null) {
    wait(true)
    fail('')
    try {
      await desktop.setRole(local ? project!.id : '', role, choice === 'Sim Default' ? 'Simulation' : choice)
      load(await desktop.defaults(project?.id))
    } catch (e) {
      fail(String(e))
    } finally {
      wait(false)
    }
  }
  return (
    <details className="role-defaults" open={expanded || undefined}>
      <summary>Model defaults</summary>
      <fieldset disabled={busy || !saved} className="dialog-stack">
        <select
          aria-label="Default scope"
          value={scope}
          onChange={(e) => {
            setLocal(e.target.value === 'project')
            setRole('default')
          }}
        >
          <option value="personal">This computer</option>
          {project && <option value="project">Project · {project.title}</option>}
        </select>
        <select aria-label="Research role" value={role} onChange={(e) => setRole(e.target.value)}>
          {Object.entries(labels)
            .filter(([id]) => !local || id !== 'initialization')
            .map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
        </select>
        <div className="ws-row">
          <ProviderChoice
            label="Default"
            providers={providers}
            value={model === 'Simulation' ? 'Sim Default' : model}
            simulated={['Sim Default']}
            onChange={change}
          />
          <button className="ws-btn" disabled={!current} onClick={() => change(null)}>
            Reset default
          </button>
        </div>
        <small>
          {current ? 'Saved' : 'Inherited'} · {model === 'Simulation' ? model : destination(model)}. Changes
          stay on this computer. Each CLI uses its own single sign-in.
        </small>
        {model !== 'Simulation' && (
          <small>{missingDefault(model, providers) || choiceError(model, providers)}</small>
        )}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </details>
  )
}
