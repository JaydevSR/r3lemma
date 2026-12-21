import { useState } from 'react'
import { Modal } from '../Dialogs'
import { example } from '../example'
import { concerns } from '../impact'
import { dependency, assessment } from '../review'

function sample() {
  const p = example()
  const data = p.items.find((i) => i.id === 'dataset')!
  const passage = p.items.find((i) => i.id === 'limits')!
  passage.summary = 'In these comparisons, size and time step each lowered Q by 0.04375.'
  passage.assessment = {
    ...assessment(passage),
    inputs: [dependency(data, 'Rows 1, 4 and 6', passage.summary)],
  }
  return { p, data, passage }
}

export function Example({ close }: { close: () => void }) {
  const [corrected, set] = useState(false)
  const { p, data, passage } = sample()
  if (corrected) data.summary = data.summary.replace('80, 0.1000, 1.05625', '80, 0.1000, 1.06000')
  const changed = concerns(p, new Map())[0]?.paths.find((path) => path.quote === passage.summary)
  return (
    <Modal title="Try a correction" close={close}>
      <div className="dialog-stack first-example">
        <small>Worked example · Disposable copy · No model calls</small>
        <h3>
          Can system size alone explain the change in <i>Q</i>?
        </h3>
        <p>No. Even at fixed size, a smaller time step lowered Q.</p>
        <div className="sample-quote">
          <small>Saved in the paper</small>
          <p>{passage.summary}</p>
        </div>
        <details>
          <summary>Simulation table · Six rows</summary>
          <pre className="ws-quote" tabIndex={0}>
            {data.summary.split('Source:')[0]}
          </pre>
        </details>
        <p>
          {corrected
            ? 'Record 6 has changed. Record 5 still reads 1.05625.'
            : 'Record 6 at L = 80 and h = 0.1000 needs a correction.'}
        </p>
        {changed ? (
          <div role="status" className="sample-change ws-reveal">
            <strong>One linked sentence needs review</strong>
            <p>“{changed.quote}”</p>
            <p>
              The decreases are now 0.04000 and 0.04750. They differ, but changing time step still changes Q at
              fixed size.
            </p>
            <small>Prepared explanation for this example. In your project, you decide what to revise.</small>
          </div>
        ) : null}
        <div className="ws-actions">
          <button className="ws-btn" onClick={close}>
            Back to my question
          </button>
          <button className="ws-btn primary" onClick={() => set(!corrected)}>
            {corrected ? 'Reset example' : 'Change 1.05625 to 1.06000'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
