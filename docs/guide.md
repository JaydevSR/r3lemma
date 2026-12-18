# Using r3lemma

See the [README](../README.md#install-r3lemma) for Windows, macOS and Linux downloads. The desktop app and [browser prototype](#open-the-browser-prototype) keep separate projects. Use [JSON import](#bring-a-project-into-the-desktop-app) to bring a copy into the desktop app.

## Start a desktop project

1. Select **New project**, enter a name and a question, and choose an existing folder with **Browse** or type its full path. Each project needs its own folder. The app creates `project.sqlite3` there and refuses to replace an existing database.
2. Select **Edit question**, edit the question and choose **Save changes**. Wait for **Saved locally**. If saving fails, the editor keeps the draft open. For a conflicting edit, **Review latest** shows the saved version alongside your draft. Saving again replaces that version.
3. Close the app, relaunch it and select the project in the sidebar. If you moved its folder, use **Locate project** to select the new location. The app checks project identity even when two projects have the same title.

The sidebar lists projects from a local registry. Project databases stay in the folders you choose. Keep the registry and those folders together when moving your work, or [back up and restore](#back-up-and-restore) each project.

| System | Default registry file |
| --- | --- |
| Windows | `%LOCALAPPDATA%\org.r3lemma.workspace\registry.sqlite3` |
| macOS | `~/Library/Application Support/org.r3lemma.workspace/registry.sqlite3` |
| Linux | `~/.local/share/org.r3lemma.workspace/registry.sqlite3` or the same subpath under `$XDG_DATA_HOME` |

Set `R3LEMMA_DATA` to a separate directory to isolate the registry.

### Create a project from a brief

**New project** opens in **Manual** mode, which works offline. Choose **Assisted** to review an outline before creating a project.

1. Enter a project name and research question. Add the desired contribution and constraints if useful. You can work from the brief alone or use **Add excerpt** to paste notes and reference passages. Select each excerpt you want to share.
2. Choose a [provider](#choose-a-provider). The default simulation runs locally. **Preview request** shows the destination, the [initialization skill](../skills/initialize-research-project/SKILL.md), the brief and the included excerpts. Check the list of omissions, then select **Generate draft** to send the request.
3. Review the proposed sections, hypotheses, open questions, source links and tasks. Edit the outline or add comments. **Back to brief** lets you change the inputs and preview another request. **Regenerate draft** adds an alternative without overwriting your edits. Switch between them with **Draft version**.
4. **Discard draft** removes the displayed version and keeps the brief. **Return to draft** reopens a remaining version. The app keeps the brief and alternatives in memory only while the creation dialog is open.
5. To keep the displayed version, choose an existing project folder and select **Approve project**. Only linked excerpts become notes or references in review. Comments become open instructions. Every task starts unmarked and no work runs automatically.

### Bring a project into the desktop app

1. In the browser prototype, open a project and choose **Export project**. You can also use a copy of the workspace's `projects.json` while the server is stopped.
2. On desktop choose **Import project**, select the JSON file and choose **Preview import**. Check the project name, root question and record counts. For a workspace with several projects, select the one you want.
3. Choose an empty destination folder, then **Import project**. The app creates an independent project. The source stays untouched. **Export JSON** saves the active project's records to a new file without copying attachments.

### Review the project

- Press **↓ → ↓ Enter** from the root of the imported [finite-size example](#try-the-finite-size-example) to open **Sources of variation**. **Edit node** lets you change the parent and sibling position. Use **Add subsection** to create a child. Press **Esc** to close the task drawer, then **Esc** again to return to the selected node.
- Use a speech bubble to annotate a line, or **Add comment** for the whole item. Information adds guidance. Instructions stay open until resolved. **Comments** keeps the original quote and flags uncertain matches. **History** shows prior wording.
- In **Knowledge graph**, filter by type and follow relationships with the arrow keys and **Enter**. In **References**, enter a DOI or URL to reuse a source. Each incoming **Cites** link with a distinct locator counts as a separate citation. Select a count to inspect its passages. **Show usage** also includes other relationships.
- Press **Ctrl+K** to search the current project's saved text, including task details, reference metadata and locators. Use **↑ ↓** and **Enter** to inspect a match. **Esc** returns to the previous view. **Rebuild index** recreates the search index without editing project records.

### Trace the inputs to a finding

1. Open a **Code** or **Data** item. Under **File versions**, choose a file or enter a full path. To keep it with the project, place it in the project's `managed` folder and use a path such as `managed/runs.csv`. Choose **Record version**. This records the location, time, size and SHA-256 digest. With Git on PATH, a Git revision appears when the bytes match the committed file.
2. Link the input to a **Result** in the graph. In the result's **Recorded inputs**, choose **Use recorded version**. Each finding keeps its own choice. A matching digest confirms the file contents. It cannot establish whether the calculation ran.
3. Use **Check files** after editing or moving a file. Restoring identical bytes clears the warning. To adopt a change, record the file again, then choose **Use newer version** on the finding. **Earlier versions** lets you return to a previous choice. **History** keeps the previous association. Save old file contents separately if you need to reproduce them.

### Review work locally

1. Open a task or choose **Add task**, select a depth and **Mark for next batch**. Choose **Task context** to see the question, branch objectives and guidance, the local item and the task. Expand **Linked material** to choose evidence. The choices apply to tasks and rework on that item and save automatically. Desktop starts with no optional material unless the project already has a saved selection.
2. **Review batch** lists marked, unfinished tasks across the active project. Change a depth or remove a task here. Read the **Orchestrator brief**, then select a task to review the text for its worker. **Rework** on an item shows its wording, task descriptions and open instructions with the original quotes.
3. **Copy text** copies the displayed text. **Save preview** saves the current review in the local project. Reopen it after an edit to see whether its inputs changed. Check the updated text before choosing **Refresh saved preview**. A batch preview includes the brief and all its worker messages.

### Run a local simulation

The desktop app defaults to simulated responses on this computer. Simulation sends no text to an AI provider. Saving or closing a preview starts no work.

- **Rework** uses one call. Choose a simulated response, save the preview and select **Run rework**. Compare the revised wording with the previous text in **History**. Instructions stay open if the reply skips them or leaves their field unchanged.
- In **Review batch**, expand **Models**. Choose the allowed workers, then review the messages. The enforced limit covers each task and, when used, one planning call, up to 50 launches. Spending preferences are advisory. Save the preview and select **Start batch**.
- **Supervised** starts only the planner. Inspect and edit the assignments in **Runs**, then approve or reject the plan. It can wait through a restart. **Manual** requires a worker on every task and skips the planner. Choosing **Automatic** authorizes a valid plan to proceed after the initial confirmation.
- Pin a worker on a task to restrict the assignment. **Local only** requires simulated or loopback processing, including planning. Use **Manual** or a local planner for these batches. Changed inputs stop subsequent dispatch. Reject a stale plan and review the unfinished tasks again.
- Open **Runs** to inspect one assignment at a time, including the model, recorded request, input revisions and reply. A successful result leaves the queue. If an item or selected input changes while you wait, **Needs review** keeps the suggestion separate from your edits.
- Choose **Promote to finding** on a completed result to create a linked finding **In review**. You can trace the finding to the task, run and selected evidence. Marking a task complete and accepting a finding are separate choices.

### Review changed evidence

If a selected source or a recorded link has changed since the run, **Runs** lists it above **Compare inputs**. Expand the comparison to see what the worker received alongside the current text, including citation locations. **Open current item** takes you to the live record. Older runs may show the whole recorded request.

Choose **Cancel** to leave the answer in **Runs**, or **Promote earlier answer** to keep the original reply and source revisions in a finding **In review**. The app checks again when you promote. If the task or a selected item is missing, the reply remains available in **Runs** but promotion is blocked.

Open the finding’s **Overview** to check for later changes against the same run. Comparing inputs is local and uses no model calls. A JSON copy omits run history, so it cannot show the original request. Use a project backup to keep that history.

### Trace a correction

Open a finding in the graph and expand **Claim and evidence**. Start with its existing wording, then state your claim, assumptions and limits. In a section, use **Passage dependencies**. Choose what this item relies on, add an optional source location and paste an exact quote from the passage. Choose **Confirm dependency** for each source and **Save review details**. Suggestions follow link direction. Confirming a source leaves the citation and prompt selection alone. Choose any recorded file version separately.

Open **Review** in the project toolbar to see the inbox. Expand a concern to follow direct and indirect paths or compare recorded and current text. A non-unique quote is shown for manual inspection. **Check files** compares pinned digests within the existing file permissions. Check again after changing a file outside the app. A new recorded version does not replace the version you chose.

On a finding, **Raise objection** records a human challenge. For a promoted result, **Second opinions** lets you inspect the original answer or request a separate review. Select text in a saved response, choose **Use selected excerpt**, edit the objection and explicitly save it. A reviewer’s opinion alone changes no finding.

Choose a target for each decision. **Keep wording** needs a reason. **Needs revision** records a proposal. Edit the document yourself, then **Confirm correction** against the new wording. You can also keep a finding as a historical account. Sign off when every target has a decision. A separate objection remains open. **Keep in Runs** dismisses an earlier-answer reminder for that change without deleting the comparison.

**Export offline review** prepares a read-only HTML file for one finding. Select a revision, include only the excerpts you intend to share, and inspect **Preview HTML**. Save under a new name. The app does not send the file. The recipient needs only a browser.

#### Try the finite-size example

In an isolated pilot copy, confirm that **Both inputs affect Q** relies on **Simulation table** and that **Controlled runs** uses the last two rows. Confirm the three passages in **Sources of variation**, **Limits of the claim** and **Discussion** against the finding. Leave **Initial data** as background. Change Q for L = 80 and h = 0.1 to 1.06000 in the table text.

For a separate usability exercise, ask a colleague to reopen the project and identify the affected passages within one minute. Record elapsed time, missed passages, unnecessary revisions and calls. The expected review revises the controlled result, the two differences (0.04000 and 0.04750) and the equality statement. The conclusion that size alone cannot account for the difference survives. The app traces evidence. The researcher checks the arithmetic and decides what to change.

### Choose a provider

Open **Provider settings** in the sidebar, even before creating a project. Settings, custom IDs and favorites stay on this computer. Exploring the list consumes no model calls. The initial selection for new work is simulation.

Expand **Model defaults** to choose a model for this computer or the active project. Initialization uses the computer settings. Explicit choices take priority, followed by project role, project default, personal role and personal default. Investigation and literature synthesis supply the initial worker pool. Choose **Use defaults** to clear a preview override. Favorites only change the picker order. Each supported CLI manages a single sign-in. Review destinations again after changing accounts.

The preview reports request length in characters and context capacity in tokens when the model catalog supplies it. In **Runs**, expand **Token usage** to see available per-launch reports. Missing counts remain unknown. The app does not estimate a bill. After checking Codex sign-in, choose **Check Codex limits** to request account limits without generating text. This reading goes stale after five minutes. Other adapters may provide no allowance data.

1. **Codex CLI** and **Claude Code** require native executables on the app's PATH. Restart r3lemma after changing PATH. If a graphical launcher cannot find your CLI, start the app from a terminal where the CLI works. On macOS, use `/Applications/r3lemma.app/Contents/MacOS/r3lemma`. On Linux, run `r3lemma`. The app checks support for restricted text and structured replies. The first list works offline. Codex supplies its bundled models. For Claude, r3lemma filters a versioned catalog by your installed CLI. **Show more** reveals older models in the picker.
2. For a trusted **Local model** server, enter its port. **Save port** stores the address without contacting it. **Refresh models** reads `GET http://127.0.0.1:<port>/v1/models` and saves the port and list on success. A failed refresh keeps your last list. For actual work the server must accept a single user message with strict JSON schema output at `/v1/chat/completions`. The app disables proxies, redirects, authorization headers and hosted fallback. Check how the server handles private text.
3. Use **Add custom model** to save an unlisted ID. Select the star beside a model to pin it to the top of its provider's list. **Forget server** removes the local configuration, cached list and local favorites. Existing project previews and run records retain their original destinations.

Choose **Refresh providers** after installing or upgrading a CLI, or to include models reported by the providers. This checks both CLIs in the background. They may contact their services using your existing sign-in. Discovery sends no project text or model prompt. If the lookup fails, you can still use the bundled list and your saved IDs. A listed model does not guarantee account access or quota.

**Check sign-in** checks the CLI account. **Sign in** starts the provider’s own login. Windows opens a separate console. On macOS and Linux, if the login needs terminal input, choose **Cancel sign-in**, run `codex login` or `claude auth login` in a terminal, then choose **Check sign-in** and **Refresh providers**. The CLI keeps your credentials. **Sign out** asks for confirmation because it can affect other apps using that CLI. It clears the models reported by that account from the list.

In **Assisted** creation, **Rework**, **Review batch** or **Delegate review**, click the current model. Use the provider icons to browse, or search across providers by name, ID or alias. Press **↓** and **Enter** to select a match. To use an unlisted ID once, choose the provider and **Enter model ID**. Choose **Done** or press **Esc** to close the picker. In a batch, expand **Models** to choose the orchestrator and **Add worker**. Uncheck any simulated workers you want to exclude.

**Reasoning effort** controls how the model approaches a request. Task depth describes the research work you want. Supported models also offer **Service tier**. Priority may use more credits. Leave either setting on **Provider default** to send no override. The controls only appear for options the app can pass to a known model under its text-only restrictions. See the [Codex configuration reference](https://developers.openai.com/codex/config-reference/) and [Claude Code effort settings](https://code.claude.com/docs/en/model-config#adjust-effort-level).

Review the prompts, destinations and options before launch. The orchestrator receives the assignment brief. Any eligible worker can receive an assigned task and its context. Changing a model or its options requires a fresh review. **Runs** shows the choices recorded for each attempt. Aliases can resolve to different model versions over time.

The app limits launches, including planning. A CLI launch may make multiple requests. Spending preferences are advisory. Each launch has a ten-minute timeout. A failure stops the sequence. Check your account and the saved history before retrying. Desktop tests use temporary CLI executables and a loopback test server. They verify the arguments, requests and recovery without checking live authentication, quota, billing or model quality.

### Ask another model to review a result

Open **Runs**, select a completed worker result and choose **Delegate review**. For example, a Claude model can check an answer from Codex. Choose the reviewer and describe what to check. The **Review request** includes the original recorded worker prompt and answer, even if the project has since changed. Check that you want to share that material with the chosen provider. Select **Save preview**, then **Start review** to authorize one new call.

Use **View original result** and **View review** to move between the two runs. A review leaves the original answer, task and findings unchanged. Reviews cannot delegate further. To get another opinion, return to the original result.

r3lemma is independent of T3 Tools Inc. The desktop picker, provider controls and discovery drivers adapt parts of [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/v0.1.16). The bundled manifest ships with r3lemma. Refresh checks your installed providers. It does not download a new manifest from GitHub. See the [third-party notices](../THIRD_PARTY_NOTICES.md) or **Provider settings → Open-source notices** in the app.

### Stop and recover work

Closing **Runs** leaves a batch running. Reopen it to check the active assignment or choose **Stop run**. Each finished result stays available. **Interrupted** means a call started but no reply was saved. **Not started** means no call was made for that assignment. After a restart, check the interrupted call before paying for another attempt.

Select the unfinished tasks you want to try again in **Runs** and choose **Review retry**. Check their current inputs and settings, save the preview and choose **Start batch**. This creates a separate run with its own planning call. Other marked tasks stay queued. To retry a rework, open the item and review its remaining instructions again.

Backups include the run history. JSON exports contain project records, including task results and promoted findings. Use a backup to preserve the full requests and replies. Import and restore both require a fresh preview for new work. Opening a project never resumes an interrupted run.

### Back up and restore

Choose **Back up project** and select a separate empty folder outside the project. The backup contains a SQLite snapshot, a checksummed manifest and the contents of the project's `managed` subfolder. Use regular files there. Linked folders, symbolic links and hard links are rejected. Keep the whole backup folder together.

The report lists missing managed files and external paths from recorded versions and recognizable paths in Data and Code summaries. For example, a summary line containing `managed/runs.csv` refers to a managed file. Back up external files separately. The backup process never reads them. External paths in imported or restored records remain unverified until you select the files on this computer for that project.

Choose **Restore backup**, select the backup and another empty folder. The app checks the database, manifest and file hashes before registering the new copy. The sidebar shows each project's folder so you can distinguish copies with the same title.

## Open the browser prototype

On Windows, double-click **Start Research.cmd**. The first launch installs dependencies if necessary and builds the app. A console window stays open while the local server runs. Press Ctrl+C in that window to stop it.

From a terminal, use Node.js 22 or later and run the following in the project directory.

```sh
npm ci
npm run dev
```

Open [the local workspace](http://127.0.0.1:4317/). Use `npm start` to serve an existing build. After editing the source, stop the server and use `npm run dev` to build again. Set `PORT` to use a different local port.

## Try the finite-size example

The first launch includes a project based on the [finite-size pilot](../experiments/finite-size/brief.md). You can also create a blank project. Opening and editing a project uses no AI services.

1. From the root press **↓ → ↓ Enter** to open **Sources of variation**. Press ↑ for a parent and ← or → for a sibling. **Home** selects the root. Drag the canvas to pan, use + or − to zoom and 0 to fit. **N** adds a subsection. **Edit node** lets you move a branch by changing its parent.
2. Hover beside a line and select its speech bubble, or use **Add comment** for the whole item. **Information** is saved to guidance immediately. **Instruction** stays open until it is resolved manually or addressed in a rework. **Rework** previews the instructions and context. **Run rework** sends the request and applies the returned edits. Review the previous wording in **History**. Status, depth, task selection, links, source metadata and previous results stay under your control.
3. Open **Verify the two differences**, choose the depth and select **Mark for next batch**. Preview **Task context**. The project question, ancestor objectives and guidance travel with the task. You can select additional linked material for the section and copy the resulting text.
4. Close the panels with **Esc**. Select **Start batch** to review marked tasks across the current project. Choose one orchestrator, allowed worker models and any preferences. Confirm **Start batch** inside the dialog to launch. The orchestrator assigns each task once and orders the work. Workers receive their own task and section context. One batch or rework can run at a time.
5. Review the results in **Latest run** or open the task. Successful tasks leave the queue. You decide when to mark them complete and whether to **Add result to knowledge graph**. This creates a linked result for review. No follow-up work starts automatically.
6. In **Knowledge graph**, filter by type and use arrows and Enter to inspect linked items. In **References**, enter a source or DOI, link it to a section or claim and record the page or equation. Click the usage counts to see each citation location.

Press **Ctrl+K** to find an item, **Ctrl+B** to toggle the sidebar, **1**, **2**, **3** to switch views and **?** for shortcuts.

## What goes to an agent in the browser prototype

The app looks for the Codex and Claude Code executables on the server's PATH. Sign in using the provider's CLI separately. Leave a model ID blank for its default or enter an ID your account can use. Discovery checks installation only. Account permissions, specific model availability and remaining credits are provider decisions.

Only a confirmed run sends project text to the selected providers. Inspect the context first. Jobs run from temporary directories with tool restrictions. They work from supplied text. A file path, URL or citation in a node is a record, and the app does not fetch its contents or run simulations. References are entered manually.

The launch limit counts one CLI invocation for rework or one orchestration call plus one per marked task, up to 50 total. Each invocation has a ten-minute timeout. A CLI may make several provider requests. Credit and quota instructions are advisory. **Stop run** cancels remaining work and cannot undo charges for calls already made.

## Storage and recovery

- The server listens on the local loopback address. Use one editing tab and one server per data directory. Project data is plain JSON on this computer. Treat it as sensitive.
- `.research-data/projects.json` holds the workspace. The previous save is kept as `projects.json.backup`. The latest job is stored separately in `last-run.json`. Set `RESEARCH_DATA` to change the directory. Back up the entire directory while the app is stopped. **Export project** downloads a snapshot of the active project.
- A newer edit to the target node takes priority. The agent's unapplied reply is kept in History. If the browser closes during a run, reopen it to collect the result. If the server stops during a run, the app flags the interruption and does not repeat the calls.
