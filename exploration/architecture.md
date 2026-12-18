# A shared workspace for research

[Explore the finite-size example](research-workspace.html). Open it in a browser and follow **Both inputs affect Q** to the measurements, calculation or method. The method links to the [NIST discussion of full factorial designs](https://www.itl.nist.gov/div898/handbook/pri/section3/pri333.htm). That source describes the design. The numerical finding comes from this project's simulations.

The prototype stores edits in the current browser when local storage is available. The measurements are a snapshot. References are entered manually. **Section context** lets a researcher choose and copy material for an existing AI service. Project files, agents and reference managers do not sync automatically.

## Design goals

A researcher returning after a week should be able to answer three questions at a glance. What are we trying to establish? What changed? Where is my input needed? The workspace should remain useful regardless of which AI service the researcher uses or how it divides its work.

## Three views of one project

**Project tree — Where does this work belong?** Start with the overarching question. Organize branches around research questions or sections of the eventual paper. Each selection shows its purpose, current finding, open tasks and next decision. Keep the path to the root visible. Use names the researcher would recognize in the manuscript.

**Knowledge graph — Why do we believe this?** Start with the selected section and its immediate connections. Label relationships in plain language, such as *supports*, *contradicts*, *assumes* and *computed from*. Distinguish published claims, project results and working hypotheses. Follow a result to the dataset, code revision and calculation that produced it. Follow the links back to every conclusion that depends on it.

**Reference library — Where did this come from?** Collect each source once. Cite it from a tree section or a specific claim, recording the relevant page, equation or passage on each citation. The library lists every place that uses a source. Updating its bibliographic details updates every citation.

The views share one record for each item. Moving a section preserves its history and links. If a dataset changes, keep the version underlying the original finding and flag dependent claims for review.

## Working from a section

1. **Select the task.** Preview the context a researcher or agent needs. Include the project question, the local objective, relevant definitions, prior results, sources and supervisor guidance. Add or remove supporting material before sharing it with an existing AI service.
2. **Choose the simplest route.** The researcher or agent can complete the task directly. Create child sections only when parts of the work deserve independent tracking. A section can outlast many conversations and involve different tools.
3. **Record the result.** Update the task and link the finding to its evidence. Give the parent section a short account of what changed, why it matters and what remains uncertain. Keep detailed calculations available on demand.

The researcher can read one update at a time, leave guidance on any section and decide when to continue. Viewing a result never starts another task.

## Example and design checks

In the [finite-size study](../experiments/finite-size/brief.md), system size and time step initially changed together. The last two rows of the [simulation table](../experiments/finite-size/measurements.csv) show the extra measurements from two trials. Either one allows a comparison at fixed size and another at fixed time step. A single section can capture that finding and support several passages in the paper.

- Can a reader trace the conclusion to both controlled comparisons and return to the same section?
- Can an agent pick up that section without reading unrelated conversations?
- Can the researcher find every use of a reference and see which findings need review after a correction?

The [earlier pendulum example](research-review.html) explored supervisor pacing.
