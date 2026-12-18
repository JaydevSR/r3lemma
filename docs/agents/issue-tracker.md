# Local Markdown tracker

The researcher chose a local tracker for this project. Publishing a spec or issue means writing a Markdown file under the ignored `.scratch/` directory. Keep planning material local unless the researcher explicitly asks to share it.

- Use one folder per feature at `.scratch/<feature>/`. Read the local index when present.
- Put the feature specification in `spec.md` and each ticket in `issues/NN-short-title.md`. Start at 01 for each feature and number dependencies first.
- Put a `Status:` field near the top using the [triage vocabulary](triage-labels.md). Use a `Blocked by:` field containing links to the required tickets by number and title, including across features. Use “None (can start immediately)” for independent work.
- A ticket is available when it is ready for an agent and every blocker is complete. Record completion in the ticket with checked criteria and a dated verification note. Keep the index in sync.
- Read a ticket together with its parent spec and any notes in the `Comments` section. Distinguish same-numbered tickets by feature. Append discussion to that section.
- Use small, demonstrable workflows with observable acceptance checks. Preserve the researcher’s approved grouping and dependencies when expanding the details.

An ignored tracker exists only on this machine. A Git clone will contain the conventions alone.
