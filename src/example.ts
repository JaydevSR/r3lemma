import { Project, Item, newItem, entry, now, uid } from './model'

export function example(): Project {
  const items: Item[] = []
  function add(
    id: string,
    title: string,
    parentId: string | undefined,
    objective: string,
    summary: string,
    status: Item['status'],
    tasks: string[] = [],
    kind: Item['kind'] = 'Section',
  ) {
    const item: Item = {
      ...newItem(title, kind, parentId),
      id,
      objective,
      summary,
      status,
      tasks: tasks.map((text) => ({
        id: uid(),
        title: text,
        depth: 'Targeted investigation',
        selected: false,
        done: false,
        details: '',
      })),
      history: [entry('Added to the example from the finite-size pilot.')],
    }
    items.push(item)
    return item
  }
  const root = add(
    'root',
    'Finite-size effects',
    undefined,
    'Can system size alone explain the change in Q?',
    'The original observations changed two inputs at once. Independent comparisons show that both matter at the tested settings.',
    'In progress',
  )
  root.guidance =
    'Use L for system size, h for time step and Q for the observable. Keep claims within the tested settings. Ask before extending the numerical study.'
  add(
    'methods',
    'Study design',
    'root',
    'Which comparisons separate the two influences?',
    'Hold one input fixed and vary the other.',
    'Complete',
  )
  add(
    'results',
    'Results',
    'root',
    'Which claims do the controlled runs support?',
    'Both inputs influence Q. The comparison does not establish a general scaling law.',
    'In progress',
  )
  add(
    'manuscript',
    'Manuscript',
    'root',
    'How should we report this finding?',
    'Describe what the controlled changes establish and where the evidence ends.',
    'Open',
    ['Prepare a concise abstract'],
  )
  add(
    'original',
    'Initial data',
    'methods',
    'What could the original runs establish?',
    'Every doubling of L coincided with halving h. The effect of one could not be separated from the other.',
    'Complete',
  )
  add(
    'controlled',
    'Controlled runs',
    'methods',
    'Separate the size and time step effects.',
    'The pilots tested opposite corners of the design. Both additional runs returned 1.05625.',
    'Complete',
  )
  add(
    'effects',
    'Sources of variation',
    'results',
    'What changes Q when the other input stays fixed?',
    'At h = 0.1, increasing L from 10 to 80 lowered Q by 0.04375.\nAt L = 80, reducing h from 0.1 to 0.0125 also lowered Q by 0.04375.',
    'In review',
    ['Verify the two differences', 'Write a sentence for the results section'],
  )
  add(
    'limits',
    'Limits of the claim',
    'results',
    'What remains unknown?',
    'The two decreases match for these endpoints. Equality elsewhere is untested.',
    'In progress',
    ['Check whether the conclusion overstates the finding'],
  )
  add(
    'figure',
    'Figures',
    'manuscript',
    'How can the two controlled comparisons be shown?',
    'Use the same axis range for both comparisons.',
    'Open',
    ['Propose a caption for a paired comparison'],
  )
  add(
    'discussion',
    'Discussion',
    'manuscript',
    'What should readers take away?',
    'A change with system size alone cannot account for this trend.',
    'Open',
    ['Draft a discussion paragraph'],
  )
  function knowledge(id: string, title: string, kind: Item['kind'], summary: string) {
    return add(id, title, undefined, '', summary, 'Complete', [], kind)
  }
  knowledge(
    'finding',
    'Both inputs affect Q',
    'Result',
    'The controlled comparison rejects both single-variable explanations. The relative contribution of each input elsewhere remains unknown.',
  )
  knowledge(
    'dataset',
    'Simulation table',
    'Data',
    'L, h, Q\n10, 0.1000, 1.10000\n20, 0.0500, 1.05000\n40, 0.0250, 1.02500\n80, 0.0125, 1.01250\n10, 0.0125, 1.05625\n80, 0.1000, 1.05625\nSource: experiments/finite-size/brief.md and the two pilot records.',
  )
  knowledge(
    'delta',
    'Difference calculation',
    'Code',
    'JavaScript expression for the change in Q\n(after - before).toFixed(5)\nSource: exploration/research-workspace.html, function change.',
  )
  knowledge(
    'mix',
    'Coupled inputs',
    'Theory',
    'When h = 1/L holds for every observation, the two expressions 1 + h and 1 + 1/L coincide.',
  )
  knowledge(
    'factorial',
    'Two-factor design',
    'Literature',
    'Two levels of each factor give four combinations in a complete design. The two additional observations fill in the missing combinations at the extremes.',
  )
  knowledge(
    'question',
    'Beyond the endpoints',
    'Note',
    'The comparison says nothing about a universal equality of contributions.',
  )
  const r = knowledge(
    'ref1',
    'Full factorial designs',
    'Reference',
    'A reference for the experimental design. The numerical values come from the project data.',
  )
  r.citation = 'NIST/SEMATECH e-Handbook of Statistical Methods · §5.3.3.3'
  r.url = 'https://www.itl.nist.gov/div898/handbook/pri/section3/pri333.htm'
  const glossary = knowledge(
    'ref2',
    'A glossary of DOE terminology',
    'Reference',
    'Definitions of experimental factors and responses.',
  )
  glossary.citation = 'NIST/SEMATECH e-Handbook of Statistical Methods · §5.7'
  glossary.url = 'https://www.itl.nist.gov/div898/handbook/pri/section7/pri7.htm'
  const edges = [
    ['methods', 'factorial', 'Uses'],
    ['original', 'mix', 'Explained by'],
    ['original', 'dataset', 'Uses', 'First four rows'],
    ['controlled', 'dataset', 'Uses', 'Last two rows'],
    ['controlled', 'ref1', 'Cites', 'Table 3.2'],
    ['effects', 'finding', 'Reports'],
    ['effects', 'dataset', 'Uses'],
    ['effects', 'delta', 'Uses'],
    ['finding', 'dataset', 'Supported by'],
    ['finding', 'delta', 'Computed with'],
    ['finding', 'factorial', 'Uses'],
    ['factorial', 'ref1', 'Cites', '§5.3.3.3'],
    ['factorial', 'ref2', 'Cites', 'Factors'],
    ['delta', 'dataset', 'Uses'],
    ['limits', 'question', 'Discusses'],
    ['question', 'finding', 'Qualifies'],
    ['discussion', 'finding', 'Uses'],
    ['figure', 'dataset', 'Uses'],
    ['limits', 'finding', 'Qualifies'],
    ['methods', 'ref2', 'Cites', 'Crossed factors'],
  ]
  return {
    id: uid(),
    title: root.title,
    items,
    links: edges.map(([from, to, label, locator]) => ({ id: uid(), from, to, label, locator })),
    color: '#69d1b3',
    updated: now(),
  }
}
