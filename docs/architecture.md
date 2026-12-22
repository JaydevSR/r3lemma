# Desktop research workspace

The [v0.4.1 desktop app](releases/v0.4.1.md) uses a [typed client](../src/platform/desktop.ts) and [Tauri commands](../src-tauri/src/main.rs) for project storage, import, backup, restore, search, supervised work and [app updates](#desktop-updates). Both apps use React, TypeScript, Vite and the same tree, graph, reference library and inspector. The browser prototype still uses the [HTTP client](../src/platform/http.ts), a local Node server and JSON files.

## Two hosts, one interface

[The build](../vite.config.mjs) compiles [startup](../src/start.tsx) separately for each host. The server serves `dist/`. Tauri embeds `src-tauri/target/webview/`. The module check rejects imports from the other host, tests and design tooling. A same-origin [appearance script](../src/boot.ts) applies validated local preferences before React starts. Its [parser](../src/preferences.ts) also handles older display preferences.

[Lapis](../src/lapis.css) defines the surfaces, text, controls, type, spacing and timing. [Shared controls](../src/controls.css) use those roles across views. Reading measure and size change independently of the controls. [Motion](../src/motion.ts) respects reduced motion and keyboard input, cancels travel in progress and leaves final geometry to the component. Map dragging, caret restoration and text selection follow direct input. The [tree and graph camera](../src/mapCamera.ts) transforms the drawing while keeping navigation controls at their original size.

[Reading positions](../src/conversation/readingPosition.ts) identify the original passage and its position in the viewport. The [inspector](../src/inspectorPosition.ts) keeps separate offsets for its tabs. These window-local positions do not edit project text. [Review reminders](../src/desktop/inboxState.ts) use device-local keys derived from the concern and its current review state. Review decisions remain part of the project.

The [browser client](../src/platform/http.ts) retains unsaved edits if a write fails. A revision conflict stops automatic writes. Users can export the current project or workspace and explicitly reload the server copy. The client validates the incoming workspace before replacing the local one.

## Desktop controls and device preferences

The desktop entry point installs [native menus and keyboard shortcuts](../src/desktop/menus.ts) before showing the window. Windows uses WebView2 for the workspace. Context menus depend on the focused editor, selected passage or tree section. [Close requests](../src/desktop/Dismissal.tsx) check pending writes and drafts across all open projects. Window coordinates and the maximized state live in [window.json](../src-tauri/src/placement.rs) beside the registry. The webview profile holds the appearance and Projects pane preferences.

The [drop handler](../src/desktop/fileDrop.ts) binds each gesture to the active composer, attachment panel, project source chooser or PDF reader. A valid drop uses the same local review as Browse. The [file-manager command](../src-tauri/src/storage/reveal.rs) checks the project identity or the most recent completed output before showing a folder or selecting an export. The file-manager command never opens the exported document.

The [command list](../src/desktop/menus.ts) supplies the actions, menu accelerators and shortcut help. Window-local handlers publish the current target and whether the action is available. The project search checks the target again after closing. [Back, Forward and Recents](../src/desktop/history.ts) store locations in the current window. [Device settings](../src/desktop/device.ts) keep display preferences, prompt templates and shortcut mappings in the local webview profile. Project-specific choices such as labels, review filters and checklist progress use the local project identity. A copied or restored project has a different identity.

## Desktop updates

The [desktop updater](../src/desktop/AppUpdates.tsx) checks the latest stable GitHub release at launch and daily while the window is open. A device preference controls automatic checks. The browser, builds without an update key and Windows portable copies make no update requests.

The [native commands](../src-tauri/src/updates.rs) accept no endpoints, file paths or package bytes from the webview. Every installation requests the same public `latest.json` manifest without sending project data. The Tauri updater selects the installed package type and processor. Rust checks the release URL against the expected version and filename. Tauri verifies the package and its signed version against the public key embedded by the [release build](packaging.md#set-up-signed-updates). OS publisher checks are separate.

The user approves a specific version. Downloaded bytes stay in memory until installation, another successful check or process exit. Choosing **Keep working** cancels the pending restart. The UI checks for unsaved work before download and again before installation. The native command checks active work before invoking the platform updater. On Windows it also checks for other processes using the executable before starting silent Setup, which relaunches the app. On macOS and Linux, r3lemma requests a restart after installation succeeds.

## Project storage and private discussions

The [storage layer](../src-tauri/src/storage.rs) separates the registry from each project's database. Version 1 roots open without a disk change. The first successful edit migrates them to [version 2](../src-tauri/migrations/002_records.sql). Ordered item and link rows retain the browser records, including nested task and feedback data. Each save validates a single project against its revision, checks the hierarchy and link endpoints, then writes the records, sidebar title and FTS5 index in one SQLite transaction. The current implementation replaces those rows and rebuilds the index on each save. Incremental writes are a future optimization for large projects.

[JSON import](../src-tauri/src/storage/exchange.rs) binds a preview to the selected project's contents. [Backup and restore](../src-tauri/src/storage/backup.rs) stage a validated database and regular managed files separately from the original. Restores reconstruct records in the application schema and assign a fresh project identity. Internal identifiers remain local to the project. A checksum detects accidental damage and provides no proof of authorship.

The [conversation journal](../src-tauri/src/storage/conversation.rs) uses an optional SQLite table separate from the exportable document. A first submission installs one project under the registry's data directory. Later turns append to the selected discussion. Thread, turn and run IDs survive backup. The switcher can display a private discussion name while the project title stays neutral. Reading positions live in the machine registry. Search combines normal FTS matches and private matches from the active project's journal and history.

Drafts and parked alternatives default to window memory. Explicit [private saves](../src-tauri/src/storage/parked.rs) insert one immutable version per ID in the registry's private_drafts table. A save keeps the exact question, named excerpts, branch information, context choices and selected revision identifiers. It replaces file bindings with a list of excerpts needing renewed access. The window drops its version only after the insert succeeds. Reading verifies the local project, discussion and branch. Restoring makes an unsent copy with a fresh ID. The registry is unencrypted, outside portable project backups, and can be copied by system backups.

Saved branch selections use the parent turn, run, UTF-16 offsets and bounded context in private journal data. [Quote resolution](../src/conversation/quote.ts) checks the original answer before highlighting. Ambiguity requires manual selection. Math rendering is local and optional. [Table copying](../src/conversation/answerTable.ts) uses complete canonical source ranges and previews formula handling before a clipboard write. These views never replace the stored answer.

## Requests, comparisons and file access

The [conversation request](../src-tauri/src/storage/runs/chat.rs) follows the approved parent path and stops at each fork. Its digest binds the rendered text, selected revisions, branch, destination, session, model settings and instruction version. Rust repeats the comparison before committing one attempt. A conversation uses the existing run lifecycle with its own role. The request's task ID field holds the stable turn ID for evidence comparison and independent review. There is no task row, planner or implicit rework. Invalid optional structure is discarded separately from the answer. Only explicit local edits change the scientific document.

The request builder also records why an earlier exchange or excerpt was left out. It measures the exact formatted UTF-8 strings and admits recent complete exchanges until one does not fit. The private report identifies that boundary independently of intentional exclusions and missing answers. Older records omit the report. Provider text excludes these explanations.

An [independent comparison](../src-tauri/src/storage/runs/chat/comparison.rs) freezes the reviewed request and both destination digests in process memory. Each launch consumes a distinct approval under a lock, repeats the revision, file, model, session and capacity checks, and writes one ordinary turn and run. The second review requires a completed first answer. Its history stops immediately before the first turn, preserving the original fork and omissions. The provider text must match byte for byte. The private records keep the first run ID and planned second destination so a partial comparison can be reopened. Backups preserve the link and exclude approvals. Restore checks the pair's order, discussion, destination, history and recorded inputs.

The [comparison dialog](../src/conversation/FreshComparison.tsx) offers a second review only while it owns the pending comparison. Closing it releases that state. A running attempt continues and can be stopped from the discussion. The [saved comparison](../src/conversation/answerComparison.ts) reads the original records and distinguishes matching, different and unverifiable inputs. Provider settings can differ even with identical request text. A critique intentionally includes the first answer. The [native tests](../src-tauri/src/storage/runs/chat/tests/paired.rs) cover approval reuse and stale inputs. The [desktop tests](../tests/workspace/paired.mjs) compare captured requests from stand-ins.

The [file selector](../src-tauri/src/storage/selections.rs) lists a bounded set of names and metadata. File grants live in the current process. The selector checks for links, validates UTF-8 and size, then verifies the chosen file and excerpt again before sending. Each text binding checks the original file digest and UTF-8 byte range in the canonical text after BOM removal and line-ending normalization. Backups keep selected text without reusable grants. The [companion format](../skills/r3lemma-handoff/SKILL.md) is plain text. Pasted instructions, file paths and URLs cannot trigger a file read.

The [PDF reader](../src/conversation/pdfSession.ts) gives a bundled worker a temporary copy of one file's bytes. The parser supplies extracted text and page metadata for the current page. Rust [checks the selection](../src-tauri/src/storage/pdf.rs) against that page, then replaces reader access with a check limited to the approved excerpt, page, offsets and file digest. Later checks reread the file to confirm its digest. They cannot return PDF bytes through the excerpt token. Permissions expire 15 minutes after opening and never survive restart. The worker, page cache and canvas are released on close. The parser does no OCR. Its extraction can differ from the displayed page. Corrections and uncertain transcriptions are marked unverified.

[Assisted creation](../src/AssistedProject.tsx) keeps the editable brief and draft versions in the creation dialog. Rust checks the excerpts chosen for generation or retention. Only excerpts explicitly included in generation enter the model's brief. The [draft session](../src-tauri/src/storage/drafts.rs) combines the versioned [initialization skill](../skills/initialize-research-project/SKILL.md) with the brief and binds a single-use preview to one provider, session and model. Generation uses the same cancellable provider adapters as supervised runs. Each draft preserves its own source choices in memory. File changes invalidate generation or installation. An outline can link only to retained sources on approval. Kept file notes without a section link attach to the root.

[Outline validation](../src-tauri/src/storage/outline.rs) checks identities, parent relationships, task fields and source links on generation and approval. The approved outline goes through the project installer. Failed saves leave the draft available. Successful installation invalidates the alternatives and prevents repeat approval. Only linked excerpts become notes or references in review. Researcher comments become open instructions on the section or task.

[Input versions](../src-tauri/src/storage/versions.rs) associate a recorded SHA-256 digest and optional Git revision with a Code or Data item. Each result selects a version independently. Matching, changed and unavailable states come from checking the files. A check leaves the records untouched. External file approvals stay in the local registry under the project ID. A restored project needs a new selection before the app will read an external path.

[Work previews](../src-tauri/src/storage/context.rs) read a committed project snapshot. The orchestrator gets a list of assignments. Each worker gets one task with branch context and explicitly selected material. Rework includes open instructions, their quotes and the target's task wording. The application sends the displayed prompt and a role-specific response schema. File contents, revision metadata and project history stay local.

The optional SQLite `work_previews` table keeps the most recent saved text and source revisions for a batch, individual task, item context or rework. Saving checks both the project revision and the digest of the displayed messages inside a transaction. Reopening compares the current scoped inputs against the saved snapshot. Ancestor revisions cover the title, objective and guidance. The local item and selected evidence retain their item revisions. Changes to other branches leave a matching preview current. Selections travel with project records. Snapshots stay in the original database so importing or restoring a copy requires a fresh review.

[Runs](../src-tauri/src/storage/runs.rs) begin with an explicit confirmation. Rust rechecks the approved inputs, provider settings and skill version inside the launch transaction. The orchestrator must assign each reviewed task exactly once at its approved depth to an allowed worker. The backend checks the entire schedule and launch cap before starting the first worker. Each subsequent step requires the current project, run and attempt number. The window schedules delivery independently of the history dialog.

[Provider adapters](../src-tauri/src/providers.rs) start one request after the attempt commits. The [desktop](../src/Desktop.tsx) subscribes to `wait_for_reply` for that project, run and attempt. Rust releases the storage lock before awaiting the signal. A background thread stores the result before notifying the window. A late subscriber sees the completed state, and the reply remains available until delivery commits. Retrying a failed save never resends the prompt. Stop signals the active transport and prevents the next launch.

The [CLI adapter](../src-tauri/src/providers/cli.rs) checks native executables for the required flags, launches without a shell in a temporary directory, and sends text on stdin. Each approved call gets a fresh process. The [local adapter](../src-tauri/src/providers/local.rs) accepts only a port and a model ID. Its HTTP client disables redirects, retries and proxies. Both adapters limit response size and report fixed error categories.

The [CLI catalog](../src-tauri/src/providers/cli/catalog.rs) checks both providers in parallel on first use, with temporary homes for offline commands. Codex supplies its bundled list. Claude entries come from [T3 Code’s pinned manifest](../src-tauri/src/providers/cli/model-manifest.json), filtered by the installed version and the effort levels the CLI can accept. The app ships this snapshot with the executable. Provider discovery makes no background requests to GitHub.

Explicit refresh runs both native discovery protocols in temporary working directories with normal CLI sign-in locations. [Claude initialization](../src-tauri/src/providers/cli/claude_probe.rs) extracts model metadata from the matching control response. [Codex app-server](../src-tauri/src/providers/cli/codex_probe.rs) lists all pages over standard I/O and checks again if its local cache changed at startup. Both exchanges have time and size limits. Neither starts a conversation or receives project data. Existing readers can use the previous snapshot while a refresh is running. Login refreshes one provider, and sign-out discards its reported models. A listed model does not establish entitlement or available quota.

The [registry](../src-tauri/src/storage/catalog.rs) stores a local port, the last explicit loopback refresh, custom IDs and favorites separately from projects. The [picker](../src/ProviderChoice.tsx) merges the lists by provider and port. Its Base UI controls and search ranking adapt [T3 Code](../THIRD_PARTY_NOTICES.md). Reported Claude gateway routes become selectable IDs before preview. Existing alias selections retain their exact approved arguments.

The [account controls](../src/ProviderAccount.tsx) invoke a separate [CLI authentication adapter](../src-tauri/src/providers/cli/auth.rs) only on request. The adapter runs fixed commands for status, login and logout. On Windows the provider handles interactive login in a separate console. Cancellation and the ten-minute deadline stop the login process. The webview gets a coarse status or a fixed error. r3lemma saves no account identifiers, tokens or CLI output. Sign-out affects the shared CLI account and requires confirmation in the interface.

An independent review is a one-call [run](../src-tauri/src/storage/runs.rs) linked to a completed worker by project, run and task. Its [preview](../src-tauri/src/storage/context.rs) uses the recorded prompt, reply and input revisions with the researcher's review instructions. A new approval covers the reviewer and exact text. Completion stores the reply in run history without editing the project. Reviews cannot be promoted, used as delegation sources or retried as batches. History validation checks the original link on restore.

The approved worker identifier includes explicit options in a fixed order, for example `codex:example?effort=high&tier=priority`. A choice with default options retains the existing plain identifier. The scope digest, assignment allowlist and attempt history use this complete identifier. Rust checks the options against the CLI catalog at review and dispatch. Only the bare model ID reaches the model argument. The adapter passes the requested settings as separate validated CLI options. Favorites and custom IDs cannot grant new capabilities.

SQLite stores approved messages, assignments, attempts and replies in `work_runs`. Each result commits with its document edits. Changed inputs keep the response separate for review. [Rework](../src-tauri/src/storage/rework.rs) validates the entire reply before editing wording or resolving instructions. Reading history starts no work. Backup and restore copy the recorded history, mark unfinished work interrupted and omit pending replies. JSON exports omit the run log.

Runs and the finding inspector share a [comparison of recorded evidence](../src-tauri/src/storage/runs/evidence.rs). It checks the selected excerpts in the completed worker request and the revisions of its links, including locators. Task state and future context selections do not determine what gets checked. For older requests without excerpts, the comparison uses saved source revisions and shows the original request. Excerpts stay in local work records. The finding keeps the run, task and original source revisions.

Promotion recomputes the comparison in the same transaction that creates the finding, links it to current items and records its ID on the worker result. A digest ties confirmation to the worker’s answer and the differences shown. A further evidence change invalidates confirmation. A missing task or selected item blocks promotion. Repeating a successful promotion returns the existing result.

Starting work consumes the saved approval in the same transaction. Stop checks the active project and run, clears its pending reply and distinguishes an interrupted call from later assignments that never started. History treats a working record without a live owner as interrupted, including on read-only projects. A retry has a separate preview bound to the original run ID and the selected unfinished task IDs. Only those marked tasks enter the new plan. The previous results stay available for promotion.

A [paused comparison](../src/conversation/FreshComparison.tsx) keeps the first result and its plan in memory for the current window. The [native comparison handler](../src-tauri/src/storage/runs/chat/comparison.rs) withdraws the second request’s approval. Resuming requires another preview and explicit approval. A revision, destination or source change can prevent the second call.

## Assignment and usage records

The machine registry stores [role preferences](../src-tauri/src/storage/roles.rs) separately from favorites. Project overrides use the local project identity. Preview and launch resolve inherited roles again. An in-app CLI account change rotates an opaque value in the registry, invalidating pending approvals for that destination without storing account names.

Manual runs start with a worker. Supervised and automatic runs start with an orchestrator. A supervised plan commits in **Awaiting approval** with no active worker. The [assignment transaction](../src-tauri/src/storage/runs.rs) checks task coverage, current inputs, account changes, pins, local restrictions and model choices before starting a worker. The active attempt number counts actual launches. Reading a plan cannot approve it.

Only allowlisted numeric [usage fields](../src-tauri/src/providers/usage.rs) enter attempt records. The separate Codex limit check uses the CLI metadata channel and shows a temporary reading. It never writes an account report to a project.

Run alerts observe transitions while the desktop window is open. An in-app status remains available on every host. Sound requires Web Audio and desktop notifications require a secure webview with the Notification API and permission. Both start off. Windows WebView2 exposes both APIs in the packaged host. Other webview builds can omit either API, and system policy can silence delivery. The settings page checks each capability at runtime. There is no background process or system notification history reader. Only generic event text leaves the window.

## Reviewing scientific claims

The desktop presentation reads only the text of the current offline HTML review preview. It keeps a frozen view even when a background save invalidates the inspector. Workspace controls and status messages are hidden and inert. Exit or Escape returns to the preview when it is still current. A new revision or selection requires a new preview. The presentation cannot conceal other windows, operating-system alerts or native menus. Review all included prose and choose the sharing surface before presenting.

An item can carry a claim, assumptions, limits and a list of confirmed inputs. Each dependency records the source revision, material, optional relationship, locator and target quote. Project saves validate new references against the document. Older source snapshots remain readable. The prompt builder has its own field list and never follows these dependencies.

The [impact calculation](../src/impact.ts) starts with each difference, pinned file mismatch or objection. It follows confirmed inputs in reverse, retaining separate routes and stopping on cycles. Quotes identify passages. [Decisions](../src/decisions.ts) refer to the wording and support under review, so a status change or adding a note does not invalidate a decision. A sign-off covers a specific set of decisions. A new review can reopen the issue.

The [offline handoff](../src-tauri/src/storage/handoff.rs) renders escaped text with no active content. Saving checks the project revision and exact HTML against the preview and writes a new file without replacing an existing one.

[Presentation](../src/desktop/Presentation.tsx) covers the workspace before checking the reviewed HTML against a second render. Only verified text is displayed. The rest of the window remains hidden and inert on failure or a background update. [Offline review](../src-tauri/src/storage/handoff.rs) embeds the same [finding styles](../src/desktop/finding.css) in a standalone file. Saving always requires a separate action.

## What belongs where

Build one local desktop application with one Rust crate. Organize it around the decisions a researcher makes. A section can contain many tasks, an agent can work on several sections over time, and a section can exist without any agent. Expanding the research tree must never launch work.

```text
src/
  app/                 windows, navigation, shortcuts, view state
  features/
    projects/          sidebar, manual creation, generated drafts
    tree/              section layout and keyboard traversal
    inspector/         editing, comments, guidance and task drawer
    knowledge/         evidence graph and filters
    library/           sources, citation locations and usage
    runs/              context preview, batch review and results
    history/           revision comparison and recovery
  platform/            typed client, browser and Tauri implementations
  ui/                  shared controls, themes and motion
src-tauri/
  src/
    commands/          small typed entry points for the UI
    research/          projects, sections, evidence, citations and revisions
    context/           branch guidance, chosen sources and preview snapshots
    runs/              approved tasks, progress, cancellation and recovery
    providers/         Codex, Claude Code, local model and test adapters
    storage/           SQLite transactions, search, files and backup
  migrations/          ordered database schema changes
skills/                reusable research instructions and example outputs
tests/                 workflow, import and recovery tests
server/                browser backend during migration
```

Move existing components into feature folders as their responsibilities change. Keep the working tree, graph and inspector interactions. Add a shared editor module when a second feature needs the same editing behavior.

React owns drafts, selection, layout and animation. Rust owns persistent changes, file access and agent processes. Use [Tauri commands](https://v2.tauri.app/develop/calling-rust/) for operations such as moving a section or approving a project draft. A [channel](https://v2.tauri.app/develop/calling-frontend/#channels) carries live progress. On reconnect, read the saved run state. Use [Tauri’s Tokio runtime](https://docs.rs/tauri/latest/tauri/async_runtime/) for subprocesses and cancellation. Keep blocking database and file work off the UI thread.

<a id="one-project-three-views"></a>

## One project, four views

The project tree, knowledge graph and reference library show the same records from different angles. Conversation adds a private journal to that project. Keeping a passage can create an explicit link to evidence in the shared records. The registry tracks project locations. Each folder contains a SQLite database and can hold managed files. Explicit links allow existing code and large datasets to stay in place.

| Record | Rule |
| --- | --- |
| Section | One root, one parent per other section and no cycles. Moving a branch preserves identities. |
| Finding, dataset, code or source | One identity can be linked from many sections. Track the relevant file revision or content hash. |
| Relationship | Store the endpoints, meaning and optional page, equation or passage. Derive library usage from these links. |
| Comment | Keep the original quote, field and revision. Information enters guidance. Instructions remain open until addressed. |
| Task | Depth, selection, result and researcher acceptance are separate decisions. |
| Run | Keep the reviewed inputs, skill version, model choices, task attempts, outputs and disposition of each result. |

Use [SQLite FTS5](https://www.sqlite.org/fts5.html) for searchable text. Rebuild the index from the records when needed. Store PDFs, code and datasets as files. Make Git optional for code, manuscripts, skills and readable exports. Use consistent database backups alongside managed files. Keep live database files out of Git.

## Researcher control

### Portable display presets

Display presets use UTF-8 JSON with a maximum size of 4 KiB. Both the outer object and the display values are version 1. The native reader rejects unknown or duplicate fields, links and out-of-range values. A new filename is required on export. Consider the name public. Inspecting a file, previewing a layout, saving a named copy and applying its values are separate actions.

```json
{
  "version": 1,
  "name": "Field notes",
  "values": {
    "version": 1,
    "size": 15,
    "width": 720,
    "contrast": false,
    "theme": "system",
    "pane": 240,
    "compact": false,
    "folders": true,
    "more": ["backup", "export"]
  }
}
```

The name must have 1–48 UTF-16 units with no surrounding whitespace, control characters, angle brackets, colon or path separators. The allowed font sizes are 13, 15, 17, 19 and 22 px. Column widths are 560, 720, 900 and 1200 px. The pane width is an integer from 210 to 480 px. Theme is system, dark or light. The three flags are booleans. The More array contains unique sidebar IDs from create, restore, import, backup and export. These IDs affect visibility only. Files contain no project state, provider settings, user commands or credentials.

### Project control

**Create a project.** Manual creation saves a root question directly. Assisted creation lets the researcher compare and edit proposed outlines before approving one version. A draft can contain hypotheses and open questions, but only the researcher can promote a result to a finding. Proposed tasks start unmarked.

**Run a batch.** The backend prepares the exact input for each marked task from the root question, ancestor objectives, guidance and selected evidence. Show the researcher that snapshot. If any included material changes before launch, refresh the preview. The chosen orchestrator can assign and order the approved tasks within the allowed model list. The application enforces the selection, depth and call limit. Begin with sequential execution and an explicit stop control. A provider adapter reports which limits it can actually enforce.

**Handle results.** Save each task output as it arrives. An interrupted attempt requires an explicit retry. Record the source revisions used for each result. If a target or dependency has changed, preserve the proposed change for review. A rework may update the requested fields of one item and record its previous text. A task result stays available for inspection before the researcher promotes it to a finding.

## Migration order

1. **Keep the browser working.** Isolate HTTP access and retain the existing workflow tests. The whole-workspace save and latest-run lookup are temporary compatibility operations.
2. **Prove the desktop storage path.** Import a copy of the finite-size example into SQLite, move a section, add guidance, quit and reopen. Check identities, links, citations, history and search. Confirm the original JSON is untouched. Check that editing a second project cannot affect the first.
3. **Build project creation.** Exercise the shared draft flow with a fixture from the initialization skill. Verify that rejection leaves the project list unchanged and approval never starts research.
4. **Migrate execution.** Test cancellation, duplicate completion, stale context and restart with a simulated provider. Then connect the local CLIs. Retire the browser server once the native flow covers the same behavior and the import is verified.
