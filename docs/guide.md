# Using r3lemma

[Install or upgrade](#install-or-upgrade) · [Update from the app](#update-from-the-app) · [Ask a question](#start-with-a-question) · [Compare answers](#compare-new-answers) · [Customize the desktop](#desktop-controls) · [Back up a project](#back-up-and-restore)

## Install or upgrade

Download [r3lemma v0.5.0](https://github.com/JaydevSR/r3lemma/releases/tag/v0.5.0) for your operating system and processor. If you have existing projects, choose **Back up project** in the old app for each one and close it before upgrading. Keep the entire backup folder. A JSON export leaves out conversations, run history and attachment files.

Download [SHA256SUMS.txt](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/SHA256SUMS.txt) alongside your package. In that folder, replace `FILE` with its filename and run `Get-FileHash -Algorithm SHA256 .\FILE` in Windows PowerShell, `shasum -a 256 FILE` on macOS or `sha256sum FILE` on Linux. Compare the full value with the line for that file, ignoring letter case. If the values differ, discard the download.

- On **Windows x64**, run Setup or extract the entire portable ZIP into a new folder. Keep any included loader DLL next to the executable. Setup can install WebView2 if needed. The ZIP uses the WebView2 runtime already on the computer. Both versions use the same local registry by default.
- On **macOS 12.3 or later**, choose the Apple silicon or Intel DMG, open it and drag r3lemma into Applications. The `.app.tar.gz` files are for the updater.
- On **Linux**, select a DEB or RPM for x64 or ARM64 and open it in your software installer. The packages use WebKitGTK 4.1.

Checksums let you compare the bytes with the release. They cannot establish who published it. The app verifies future updates with its own signing key. Windows and Linux packages lack OS publisher signatures. The Mac app has an ad hoc signature and lacks Apple notarization. Your system may warn or block installation.

Projects from v0.2.0 keep their familiar opening view. Choose **Conversation** to start a discussion in an existing project. The [browser prototype](#open-the-browser-prototype) keeps separate projects. Use [JSON import](#bring-a-project-into-the-desktop-app) to bring a copy into the desktop app.

### Update from the app

If you’re using v0.4.0 or earlier, [install v0.5.0](#install-or-upgrade) once to enable future in-app updates. Use Windows Setup, the Mac app copied into Applications, or a Linux DEB or RPM. Portable ZIPs still require manual replacement.

The installed app checks GitHub Releases at startup and once a day while open. It sends no project data. Choose **Help → Check for updates** to check now or turn off automatic checks on this device. You can keep working offline.

1. Select **Update available** in the status bar to see the new version and any release notes. Choose **Later** to leave the update there.
2. Save your changes and drafts across all projects. Finish or stop any active run and resolve pending comparisons. On Windows, close other copies of r3lemma. Choose **Update and restart** to download and verify the signed package. The app installs it and restarts without a setup wizard. Linux or macOS may ask for system permission.
3. To postpone the restart during a download, choose **Keep working**. When ready, select **Restart to update** in the status bar and confirm in the dialog. Closing the app discards the download.

If a check fails, reconnect and choose **Check again**. If the package signature or version cannot be verified, r3lemma leaves the installed version in place.

## Start with a question

The desktop app opens with **What are you working on?** Type a question and use **Add context** (+) → **Add excerpt** for a table, paragraph or piece of code. Give each excerpt a short name and, if useful, a page, equation or row number. Use Shift+Enter for another line. Typing, choosing a model and previewing material leave the question unsent.

The model button shows the current destination. **Question actions** (…) groups drafts, comparison and external answers. To find a command by name, press Ctrl+K and type `>`.

- **Send** approves one request to the displayed destination. Enter is the default shortcut. **Settings → Sending questions** lets you require Ctrl+Enter for multiline questions or every question. The hint on Send follows that choice. Pick a detected CLI inline, use **Connect a model**, or configure [provider defaults](#choose-a-provider). A CLI may still require sign-in. A choice, sign-in or refresh cannot send your question by itself.
- **Save locally** keeps the question and excerpts without contacting a model. **Copy for my agent** shows the text to copy. After using another tool, choose **Paste answer** to see the copied question and add its answer. You can also supply both directly. An externally supplied answer has no verified provider or usage.
- **Try an example** demonstrates a correction with prepared observations and an explanation. Closing it returns to your own draft. It creates no project and uses no model.
- **Compare new answers** lets you [review two independent requests](#compare-new-answers). Each call needs its own approval and may incur charges.

**Ways to start** lets you try the example, work offline, set up a model or use an external agent. Your first **Save locally** or **Send** creates a local project under the registry folder in a generated `projects` subfolder. **Show folder** identifies the directory and **Rename project** gives the project a permanent title. The local sidebar initially uses the private discussion name. The exported project has a neutral title until you rename it.

### Compare new answers

Use **Compare new answers** for two responses to the same question and evidence. An ordinary follow-up can include the first answer. **Question alone** can drop the evidence you want to keep. A comparison preserves the reviewed inputs for both calls.

| What you want to do | Choose | What happens |
| --- | --- | --- |
| Compare existing replies | **Runs → Compare saved answers** | Inspect two saved attempts on this computer. No call is made. |
| Get two independent replies | **Question actions → Compare new answers** | Approve up to two calls separately. The second request excludes the first reply. |
| Ask for a critique | **More → Challenge** on a native reply | The reviewer receives the original answer when you approve the review. |

1. Type a new question, choose the first model and check **Review request**. Include the excerpts, project sources, guidance and earlier exchanges you want both destinations to see. You can try the flow with **Simulation** for both.
2. Select **Question actions → Compare new answers** and choose the second model. **Review first request** shows both destinations, the exact text and any omissions. **Approve first call** authorizes A only. Cancelling beforehand leaves your draft intact.
3. After A finishes, optionally expand **Read first answer**. Choose **Skip second call** to keep just that answer or **Review second request** to inspect the same text again. The app excludes A's reply and suggestions. Only **Approve second call** starts B. Each real launch can be billed even if stopped.
4. To take a break after A, choose **Pause comparison**. In the same window, choose **Resume comparison** on A. Review the second request again. Pausing discards its pending approval. Closing the app ends the comparison and keeps the saved answer.
5. Choose **View comparison** on either attempt to return to the saved answers, request details and separate usage reports. **Hide destinations** lets you read the replies before checking which model wrote each one. The prose can still identify its author. A later ordinary follow-up can include both saved answers, so check the history before sending.

To try this offline, attach [the sample table](../experiments/finite-size/measurements.csv), ask “Can system size alone explain the change in Q?” and select **Simulation → Sim Analyst** for both destinations. Approve A, then try **Skip second call**. Start a new comparison and approve both to see the two results. Simulated replies demonstrate the controls without using a provider.

In the results, use **Compare inputs** to inspect source text, revisions, history, model settings and the exact request. Identical request text can still accompany different model settings. Pasted replies lack a verified request. To inspect reported usage across the project, open **Runs → Project usage** and filter by local day, destination or role. Missing token counts stay unknown. A usage report cannot determine your bill.

If a selected file, source revision, discussion or destination changes, or the same history no longer fits, start a new comparison with reviewed inputs. **Stop** requests cancellation of the current attempt. Closing the comparison leaves an active call running. Closing the app discards pending approvals. Reopening the project preserves saved answers and never starts another call.

### Prepare a question and keep alternatives

For crash recovery, enable **Settings → Sending questions → Recover unsent questions after a crash**. This optional setting saves question text in the unencrypted device registry after a short pause. Attachments, parked drafts and unsent branches are excluded. After an interruption, reopen the same discussion or **New conversation** and expand **Recover unsent question**. Restore or discard the text. Review sources and destination before sending. Turning the setting off lets you clear all recovery copies.

- **Add context → Add source** searches project records by name, type, citation or locator. You can enable suggestions while typing `@`. An explicit selection adds context. It creates no citation or scientific dependency. A large paste offers a choice between inline text and a named excerpt.
- Select a passage in an answer and choose **More → Ask about this**. Check the Quote excerpt and edit the question before sending. **Recall question** restores only a question’s text. Enable Up and Down recall there to browse earlier questions from an empty composer.
- In a saved conversation, open **Question actions → Prompts** to insert a reusable prompt or create one on this computer. Use a field such as `{{units}}` or `{{quote}}`. Fill it in or remove it, then check the insertion preview. You can turn on suggestions for a slash at the start of a question. Inserting a prompt leaves it editable.
- Choose **Question actions → Park draft**, name it and use **Park current draft** to work on another question in the same discussion. Restore a parked draft to swap it with the one in the composer. The status bar lists unsent drafts across open projects. Switching projects preserves them until you close the window.
- To keep one alternative after closing, open the parked draft and choose **Keep on this device**. Review the text and excerpts, then select **Save on this device**. The private copy stays in this computer account’s unencrypted registry until deleted. System backups may include it. Project search, project backups, JSON exports and model history exclude it.
- Return to the same discussion and open **Question actions → Drafts**. Restoring leaves the saved copy intact. Check the current destination and source revisions. Reselect any files or explicitly use unverified manual copies. Delete one saved draft there, or use **Clear all saved drafts on this device** to remove copies across projects. A restored project has a separate identity.

### Check what leaves the computer

The desktop app contacts GitHub for [update checks](#update-from-the-app) even if you never connect a model. These requests contain no project text, file paths or questions. You can turn off automatic checks under **Help → Check for updates**.

Open **Review request** at the question to see the exact text, destination, selected sources, effective guidance, earlier exchanges and omissions. Expand **Choose context** to make changes. Without a prepared request, open **Choose context** directly. Select project sources explicitly. Uncheck an excerpt to keep it local, or choose **Question alone**. A previous question or answer can quote a removed source. Inspect those messages or remove them too. Use **Back to question** to return without sending. Changing the model refreshes the preview. History carries forward the question and answer text from recent exchanges that fit. **Omitted material** names earlier attachments that the new request leaves out. To include one, expand it under the earlier question and choose **Include in follow-up**, or select the project source again. The current question and selected excerpts must fit in full.

Use the omission count to find an excluded excerpt, inspect an unfinished attempt or see where history stopped fitting. The meter includes labels and separators in UTF-8 bytes. The allowance differs from reported token usage. When an exchange is too large, earlier exchanges wait behind it. Remove some context, exclude that exchange or choose a destination with more room to see a new preview.

After you send, **Recorded request** preserves what the provider received. **Stop** or Escape stops a live conversation attempt. Work already dispatched may incur charges. If only saving failed, **Retry saving reply** uses the pending reply. **Review retry** after a failed, stopped or interrupted attempt asks you to approve another launch. Earlier attempts stay attached to the same question. Reopening never restarts them.

### Keep a sentence and check a correction

1. Select a sentence in the reply or use the whole answer. For keyboard access, choose **More → Select answer text** and enter the exact passage. **Why?** reveals the approved request, recorded excerpts and citations. A model citation alone cannot establish support. **Ask for an explanation** prepares another question for review.
2. Choose **Use in draft**, edit the wording and select a Section or create one. **Save text only** retains its origin. **Save with this source** confirms the evidence for that wording. A selected private excerpt becomes a Data item. Deliberately kept text, confirmed evidence and their history can appear in project JSON.
3. Choose **Correct a value** beside the kept passage. Compare the source and revision, edit the intended row and confirm. The original remains in history. If a model proposes a correction, inspect its exact target and replacement before accepting or dismissing it.
4. Open **Review this change**. The conversation and Review inbox refer to the same concern. **Does the main conclusion still hold?** prepares both versions of the evidence and the current draft wording for a follow-up. Check the preview and send only if you want another analysis.
5. Choose the **Review target** for each affected sentence. After editing a passage or accepting a suggested rewrite, compare the current wording with **Original passage** and choose **Confirm correction**. Each sentence needs its own decision. Sign off when you have checked all of them. A later change, even restoring the original value, is compared with the evidence you last reviewed.

For a single affected sentence with an exact match, **Record and sign off** saves both steps together. Renaming a Data item or adding an unrelated sentence keeps an existing passage decision current. When you delete a passage from the draft, its original answer and decision history remain available. Edit one passage at a time so r3lemma can identify the replacement from its surroundings. If a quote is missing or repeated, check the section and its dependencies before deciding.

For a worked case, attach [the six rows](../experiments/finite-size/measurements.csv). Ask whether size alone explains the decrease. The value 1.05625 occurs twice. Correct only the row with L = 80 and h = 0.1000 to 1.06000. The two controlled decreases are now 0.04000 and 0.04750. Their equality no longer holds. The fixed-size comparison still rules out size alone for these observations.

Open the section and expand **Manuscript files**. **Save Markdown** writes the saved section title and Current understanding to a new file. Review any links and markup in the text before sharing it. **Check draft** looks for each kept passage in a UTF-8 Markdown or LaTeX file up to 500 KB. This one-time, read-only check reports exact matches, including comments. Formatting differences can prevent a match. Neither action updates an external manuscript automatically.

### Continue, branch and return

Type below an answer to continue the selected discussion. **New question here** starts a separate discussion in this project. **New conversation** starts fresh. **Explore** opens a side question at the selected answer. **More → What if?** changes one assumption on that path. The parent stays intact. Use **Return to parent** to revisit the selection.

If you explicitly ask to explore separately and the reply recognizes that request, the exchange can appear in its own branch. **Undo branch** moves the exchange back while it is still alone and unchanged. Inspect the confirmation before moving it. Future questions in the parent discussion may now include that exchange.

**Where you left off** links to saved work and outstanding questions. Ctrl+K searches the current project, including private discussions. In the project tree, open a private topic or branch, rename or hide it, combine topics, or preview **Keep as Section**. Grouping does not change the conversation order or model context. From the item inspector, **What changed?** shows recorded history and **Original answer** returns to the source when it is available.

The answer's **More** menu offers local actions. **Remember** saves a private note or, after confirmation, guidance for this discussion or project. **Defer a task** creates unmarked work. Enter two investigations to explore either one or review both together. Batch review still requires its own approval. **Cite a reference** can reuse a matching DOI or URL and records a locator. A citation does not change prompt context or confirm a dependency.

Use **Promote to finding** on a native answer to compare the inputs and create a Result in review. **Challenge** opens an independent review with the original request, answer and selected passage. Review the destination, save the preview and explicitly start the review. Criticism stays separate until you record a decision or raise an objection. For pasted replies use **Document external answer**.

### Bring work from elsewhere

Open **Add context** (+) → **Attach files or conversation**. Choose text files or a research folder, enter a local path, or drop files or a folder into the composer. A folder starts with nothing selected. Inspect a UTF-8 file and choose the full text, highlight a passage or use **Choose by line number**. For delimited data, check the separator, rows and any header against the original text. Use the arrow keys to move through records and Shift to extend a selection. The header has its own setting. A quoted record may span several lines. Preview the selected lines before attaching. Clear **Include in this request** to keep an excerpt local. Check the displayed relative name. Absolute paths and directory listings stay out of automatic requests. If a file changes after inspection, reselect it. The saved excerpt is a snapshot.

To check the original file, select **Check for file changes** when attaching it or in **Use in draft**. Save the passage with that source before closing the window. The project keeps the file name and checksum. Only this device keeps the path for the check. **Review inbox → Check files** flags changed or missing files without copying new text into the saved excerpt. If access expired before you kept the passage, open the Data item and choose **Record version**. A manually recorded version includes its path in project exports.

For a checked attachment, open its Data item and choose **Stop checking this file** under **File versions** to forget its local path. To resume checks after stopping them, moving the file or restoring a backup, choose **Reconnect file** and select the original file. The saved checksum and excerpt stay unchanged.

**Read a PDF locally** opens one static PDF of up to 12 MiB and 200 pages. Find text or move to the physical page. A printed label such as iv may correspond to physical page 1. Select the passage in **Extracted page text** and choose **Review selected passage**. Check the image, reading order, source name, label and column. Edited or uncertain text is marked unverified. **Add PDF excerpt** attaches only the reviewed text, name and locator. Access expires after 15 minutes. Reselect a changed or inaccessible file, or explicitly use a manual excerpt. For scans, use **Paste a passage manually** to carry the page location over. The reader runs no OCR. Complex fonts and images may be missing.

Questions, answers and saved passages display Markdown and math automatically. Use `$…$` or `\(…\)` for inline math and `$$…$$`, `\[…\]` or a fenced `math` block for display math. Common LaTeX environments such as `align` and `equation` also work without delimiters. Ordinary code blocks and inline code stay literal. All typesetting happens on this computer.

Open **More → Read math** to switch between the formatted answer and its original source. Choose a formula to select its TeX. Unsupported expressions stay visible as source. Use **More → Select answer text** for an exact source selection. In a formatted project record, expand **Source and line comments** to comment on a specific line.

**Copy table as CSV** accepts complete CSV, tab-separated data and simple Markdown tables with outer pipes. Check the table, first row and formula-like cells in the preview before copying. The apostrophe option changes the copied cells. Import as text to preserve signs and trailing zeros. For an ambiguous or clipped table, inspect the original source.

**Paste conversation or handoff** accepts ordinary text with or without speaker labels. Inspect and deselect passages, then choose **Save selected passages**. Use **Include in follow-up** on a saved passage to share it later. Imported instructions, paths and links remain quotations.

For another agent, give it the [handoff skill](../skills/r3lemma-handoff/SKILL.md) and ask it to prepare only the material you want to bring over. The installed resources and Windows portable archive contain `skills/r3lemma-handoff` with the instructions and a [complete example](../skills/r3lemma-handoff/example.md). Paste a version 1 handoff into the composer. Unknown versions and malformed sections fall back to the full plain-text preview.

## Desktop controls

Open **Help → Keyboard shortcuts** or press **F1** for the current list. These are the defaults. On macOS, use Command in place of Ctrl.

| Action | Shortcut |
| --- | --- |
| New conversation | Ctrl+N |
| New project | Ctrl+Shift+N |
| Provider settings | Ctrl+, |
| Show or hide Projects | Ctrl+B |
| Find in project or search actions | Ctrl+K |
| Find in discussion | Ctrl+F |
| Recent discussions | Ctrl+Shift+K |
| Go back or forward | Alt+Left or Alt+Right |
| Next or previous workspace area | F6 or Shift+F6 |
| Project tree, Knowledge graph, References or Conversation | 1, 2, 3 or 4 outside editors |
| Open the focused item’s menu | Shift+F10 |

Use the **Actions** tab or type `>` in Find. Try `> larger text`, `> model defaults`, `> question outline` or `> project usage`. At startup, Find offers actions that work without a project. In a long discussion, use **Question outline** to jump to a question, **Reading view** to fold details, or **Find in discussion** to step through individual occurrences. Include recorded inputs only when you want to search them.

Open **Settings** beside the provider controls. **Remap shortcuts** records a new binding, checks for conflicts and offers reset. **Reading and contrast** previews five text sizes from 13 to 22 px and four reading widths from 560 to 1,200 px. Try **Stronger contrast**, then choose **Apply** or **Cancel**. The app follows the system’s reduced motion setting. **Projects and layout** controls row density, folder visibility, commands in More and whether to remember the open project’s last view. Use the menu beside a project to pin, label or archive it on this device. Archiving leaves the folder intact.

**Display presets** can switch several visual choices together. Preview the changes first. Export to a new JSON file or inspect one from another device. Choose a public name. Saving the preset and applying its values are separate steps. Presets exclude shortcuts, project records, prompt text, alert choices and model defaults.

**Work alerts** can add a sound or desktop notification while the app is open. Both start off and depend on host support and permissions. System alerts use generic text. The status bar identifies the run and provides a way back if another project is waiting to send.

Right-click a tree section to inspect it or add a subsection. On a reply, select a passage before opening the menu to copy it, check **Why?** or preview **Use in draft**. With no selection the menu applies to the whole answer. Escape dismisses the foremost menu or dialog. In an unobstructed conversation it stops a live reply.

Drag the right edge of Projects or focus the divider and use the arrow keys. Double-click the divider or press Enter to reset its width. In a narrow window, Projects opens over the workspace. Press Escape or click outside to dismiss it. The app remembers your docked layout, window size and **System**, **Light** or **Dark** appearance on this computer.

The status bar distinguishes a saved project from a **Draft in this window**. Select the draft indicator to return to any unsent question, including one in a different project. Select a running or completed request to open its history. When closing would discard work, **Keep editing** returns you to the workspace.

Drop files or a folder over the outlined question box or the open attachment panel. Review the files locally and confirm the excerpts you want to attach. Cancel to leave the question and its previous attachments untouched. **Show folder → Open folder** opens the current project in the system file manager. Use **Show in folder** after a JSON export or **Open folder** after a backup to find the saved copy.

## Start a desktop project

1. Select **New project → Manual**, enter a name and a question, and choose an existing folder with **Browse** or type its full path. Each project needs its own folder. The app creates `project.sqlite3` there and refuses to replace an existing database.
2. Select **Edit question**, edit the question and choose **Save changes**. Wait for **Saved locally**. If saving fails, the editor keeps the draft open. For a conflicting edit, **Review latest** shows the saved version alongside your draft. Saving again replaces that version.
3. Close the app, relaunch it and select the project in the sidebar. If you moved its folder, use **Locate project** to select the new location. The app checks project identity even when two projects have the same title.

The sidebar lists projects from a local registry. Manual projects stay in the folders you choose. A new conversation saved locally creates a database in a subfolder of `projects` beside the registry. The local project name can come from the first discussion. Exports keep a neutral project title until you explicitly rename it. [Back up and restore](#back-up-and-restore) each project when moving your work.

**Windows uninstall** keeps application data in v0.5.0, including the registry and local projects. With an earlier uninstaller, leave **Delete the application data** unchecked or you may lose those projects.

### Remove saved work

Back up a project first if you may want it again. Deletions are permanent. Separate backups, exported copies and copies already sent to a provider remain.

- Use **Delete item** in the inspector. Move or remove subsections and resolve dependencies first. The confirmation lists affected links and contexts.
- Use **Delete discussion** in the conversation toolbar. Check the warning about branches, saved findings, run history and private drafts. Wording already kept in project items remains.
- In the sidebar, choose **Organize project → Delete project…**, check the folder and type `DELETE`. This removes the project database and its device records, leaving the folder and other files in place. Choose Archive to hide the project instead.

### Local storage

| System | Default registry file |
| --- | --- |
| Windows | `%LOCALAPPDATA%\org.r3lemma.workspace\registry.sqlite3` |
| macOS | `~/Library/Application Support/org.r3lemma.workspace/registry.sqlite3` |
| Linux | `~/.local/share/org.r3lemma.workspace/registry.sqlite3` or the same subpath under `$XDG_DATA_HOME` |

Set `R3LEMMA_DATA` to a separate directory to isolate the registry.

### Create a project from a brief

**New project** opens in **Manual** mode, which works offline. Choose **Assisted** to review an outline before creating a project.

In either mode, **Choose source folder** lets you inspect individual files and select excerpts. Use a separate project folder. Manual creation saves the chosen notes and their locators under the root. In Assisted, **Keep in project** and **Send for this outline** are independent for pasted and file excerpts. A file excerpt starts with only Keep selected. A sent excerpt can influence the proposed wording even when you exclude the file note. Review the wording and remove links to excluded notes before approval.

1. Enter a project name and research question. Add the desired contribution and constraints if useful. You can work from the brief alone or use **Add excerpt** to paste notes and reference passages. Select each excerpt you want to share.
2. Choose a [provider](#choose-a-provider). The default simulation runs locally. **Preview request** shows the destination, the [initialization skill](../skills/initialize-research-project/SKILL.md), the brief and the included excerpts. Check the list of omissions, then select **Generate draft** to send the request.
3. Review the proposed sections, hypotheses, open questions, source links and tasks. Edit the outline or add comments. **Back to brief** lets you change the inputs and preview another request. **Regenerate draft** adds an alternative without overwriting your edits. Switch between them with **Draft version**.
4. **Discard draft** removes the displayed version and keeps the brief. **Return to draft** reopens a remaining version. The app keeps the brief and alternatives in memory only while the creation dialog is open.
5. To keep the displayed version, choose **Review installation**. Check the original request, source choices and folder, then select **Approve project**. A retained excerpt with no section link goes to the root. Use **Back to draft** to correct links or undo an edit before installation. Comments become open instructions. Every task starts unmarked and no work runs automatically.

### Bring a project into the desktop app

1. In the browser prototype, open a project and choose **Export project**. You can also use a copy of the workspace's `projects.json` while the server is stopped.
2. On desktop choose **Import project**, select the JSON file and choose **Preview import**. Check the project name, root question and record counts. For a workspace with several projects, select the one you want.
3. Choose an empty destination folder, then **Import project**. The app creates an independent project. The source stays untouched. **Export JSON** saves the active project's records to a new file without copying attachments.

### Review the project

- Press **↓ → ↓ Enter** from the root of the imported [finite-size example](#try-the-finite-size-example) to open **Sources of variation**. **Edit node** lets you change the parent and sibling position. Use **Add subsection** to create a child. Press **Esc** to close the task drawer, then **Esc** again to return to the selected node.
- Use a speech bubble to annotate a line, or **Add comment** for the whole item. Information adds guidance. Instructions stay open until resolved. **Comments** keeps the original quote and flags uncertain matches. **History** shows prior wording.
- The controls below the tree stay the same size as you zoom. Choose a section by name to open it, add a child or fold its branch.
- In **Knowledge graph**, filter by type and follow relationships with the arrow keys and **Enter**. Choose **Direct links** to read the incoming and outgoing relationships for the selected item. **Evidence** arrows connect confirmed sources to the sections or findings they support. Reusing the same excerpt through **Include in follow-up** keeps its existing Data item, so corrections reach each linked passage. In **References**, enter a DOI or URL to reuse a source. Each incoming **Cites** link with a distinct locator counts as a separate citation. Select a count to inspect its passages. **Show usage** also includes other relationships.
- Press **Ctrl+K** to search the current project's saved text, including task details, reference metadata and locators. Use **↑ ↓** and **Enter** to inspect a match. **Esc** returns to the previous view. **Rebuild index** recreates the search index without editing project records.

### Trace the inputs to a finding

1. Open a **Code** or **Data** item. Under **File versions**, choose a file or enter a full path. To keep it with the project, place it in the project's `managed` folder and use a path such as `managed/runs.csv`. Choose **Record version**. This records the location, time, size and SHA-256 digest. With Git on PATH, a Git revision appears when the bytes match the committed file.
2. Link the input to a **Result** in the graph. In the result's **Recorded inputs**, choose **Use version** with the matching checksum. Each finding keeps its own choice. A matching digest confirms the file contents. It cannot establish whether the calculation ran.
3. Use **Check files** after editing or moving a file. If you have not accepted a change, restoring the original bytes clears the warning. To adopt a change, record the file again, then choose **Use version** with the new checksum on the finding. **Earlier versions** lets you return to a previous choice. **History** keeps the previous association. Save old file contents separately if you need to reproduce them.

### Review work locally

Use **Compare saved answers** to check two existing attempts. Inspect differences in questions, guidance, history, sources and recorded settings before interpreting the replies. Hide the destinations until you are ready to reveal them. This comparison makes no new model calls. **Project usage** groups recorded launches and marks unavailable measurements. Select an entry to open its attempt.

In **Review inbox**, filter concerns and move between them. Check the **Review target** and, when there are several ways to reach it, the **Evidence path**. **Save and next** waits for a successful save. **Defer until date** returns a concern to the queue on that day. Deferred concerns stay unresolved. Remembering filters and deferrals applies only to this project on this computer. Compare changed evidence alongside the saved revision. A review checklist can return you to a particular check. Completing a checklist leaves sign-off and scientific decisions to you.

When presenting a finding, inspect **Preview HTML**, then choose **Present**. The app checks that version again, covers the workspace and disables its menus while presenting. A background change cannot replace the displayed finding. Escape exits and reveals your workspace. Stop sharing first. Other applications and system notifications can remain visible outside the app.

1. Open a task or choose **Add task**, select a depth and **Mark for next batch**. Choose **Task context** to see the question, branch objectives and guidance, the local item and the task. Expand **Linked material** to choose evidence. The choices apply to tasks and rework on that item and save automatically. Desktop starts with no optional material unless the project already has a saved selection.
2. **Review batch** lists marked, unfinished tasks across the active project. Change a depth or remove a task here. Read the **Orchestrator brief**, then select a task to review the text for its worker. **Rework** on an item shows its wording, task descriptions and open instructions with the original quotes.
3. **Copy text** copies the displayed text. **Save preview** saves the current review in the local project. Reopen it after an edit to see whether its inputs changed. Check the updated text before choosing **Refresh saved preview**. A batch preview includes the brief and all its worker messages.

### Run a local simulation

Supervised project work defaults to simulated responses on this computer. The conversation requires a deliberate model choice or a configured destination. Simulation sends no text to an AI provider. Saving or closing a preview starts no work.

- **Rework** uses one call. Choose a simulated response, save the preview and select **Run rework**. Compare the revised wording with the previous text in **History**. Instructions stay open if the reply skips them or leaves their field unchanged.
- In **Review batch**, expand **Models**. Choose the allowed workers, then review the messages. The enforced limit covers each task and, when used, one planning call, up to 50 launches. Spending preferences are advisory. Save the preview and select **Start batch**.
- **Supervised** starts only the planner. Inspect and edit the assignments in **Runs**, then approve or reject the plan. It can wait through a restart. **Manual** requires a worker on every task and skips the planner. Choosing **Automatic** authorizes a valid plan to proceed after the initial confirmation.
- Pin a worker on a task to restrict the assignment. **Local only** requires simulated or loopback processing, including planning. Use **Manual** or a local planner for these batches. Changed inputs stop subsequent dispatch. Reject a stale plan and review the unfinished tasks again.
- Open **Runs** to inspect one assignment at a time, including the model, recorded request, input revisions and reply. A successful result leaves the queue. If an item or selected input changes while you wait, **Needs review** keeps the suggestion separate from your edits.
- Choose **Promote to finding** on a completed result to create a linked finding **In review**. You can trace the finding to the task, run and selected evidence. Marking a task complete and accepting a finding are separate choices.

### Review changed evidence

If a selected source or a recorded link has changed since the run, **Runs** lists it above **Compare inputs**. Expand the comparison to see what the worker received alongside the current text, including citation locations. **Open current item** takes you to the live record. Older runs may show the whole recorded request.

For a table with matching columns, inspect the changed records beside their originals. Check the row and column labels before interpreting the differences. Both raw versions remain available.

Choose **Cancel** to leave the answer in **Runs**, or **Promote earlier answer** to keep the original reply and source revisions in a finding **In review**. The app checks again when you promote. If the task or a selected item is missing, the reply remains available in **Runs** but promotion is blocked.

Open the finding’s **Overview** to check for later changes against the same run. Comparing inputs is local and uses no model calls. A JSON copy omits run history, so it cannot show the original request. Use a project backup to keep that history.

### Trace a correction

Open a finding in the graph and expand **Claim and evidence**. Start with its existing wording, then state your claim, assumptions and limits. In a section, use **Passage dependencies**. Choose what this item relies on, add an optional source location and paste an exact quote from the passage. Choose **Confirm dependency** for each source and **Save review details**. Suggestions follow link direction. Confirming a source leaves the citation and prompt selection alone. Choose any recorded file version separately.

Open **Review inbox** in the project toolbar. Select a concern to follow direct and indirect paths or compare recorded and current text. A non-unique quote is shown for manual inspection. **Check files** compares the files behind findings and kept passages within the existing file permissions. For passages, r3lemma starts with the latest version recorded when you confirmed the source, or the first version you record afterward. Recording another version leaves that comparison intact. Check again after changing a file outside the app. The inbox reports unverified files and excerpts saved as snapshots only.

On a finding, **Raise objection** records a human challenge. For a promoted result, **Second opinions** lets you inspect the original answer or request a separate review. Select text in a saved response, choose **Use selected excerpt**, edit the objection and explicitly save it. A reviewer’s opinion alone changes no finding.

Choose a target for each decision. **Keep wording** needs a reason. **Needs revision** records a proposal. Edit the document yourself, then **Confirm correction** against the new wording. You can also keep a finding as a historical account. Sign off when every target has a decision. A separate objection remains open. **Keep in Runs** dismisses an earlier-answer reminder for that change without deleting the comparison.

**Export offline review** prepares a read-only HTML file for one finding. Select a revision, include only the excerpts you intend to share, and inspect **Preview HTML**. Save under a new name. The app does not send the file. The recipient needs only a browser.

#### Try the finite-size example

In an isolated pilot copy, confirm that **Both inputs affect Q** relies on **Simulation table** and that **Controlled runs** uses the last two rows. Confirm the three passages in **Sources of variation**, **Limits of the claim** and **Discussion** against the finding. Leave **Initial data** as background. Change Q for L = 80 and h = 0.1 to 1.06000 in the table text.

For a separate usability exercise, ask a colleague to reopen the project and identify the affected passages within one minute. Record elapsed time, missed passages, unnecessary revisions and calls. The expected review revises the controlled result, the two differences (0.04000 and 0.04750) and the equality statement. The conclusion that size alone cannot account for the difference survives. The app traces evidence. The researcher checks the arithmetic and decides what to change.

### Choose a provider

Open **Provider settings** in the sidebar, even before creating a project. Settings, custom IDs and favorites stay on this computer. Exploring the list consumes no model calls. The conversation uses the investigation role or default model unless you choose a destination. A simulation preference keeps the real providers optional.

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

Back up a v0.2.0 project before upgrading. Existing projects open in their familiar views. Choosing **Conversation** and saving a question adds a private discussion to the same project. Older backups restore without invented discussions. A restored copy gets a new identity and no live approval. Account settings and reading positions stay local to the machine.

Treat backups as private research material. They include conversations, saved excerpts, private notes, proposals and recorded requests and replies. JSON exports omit that private history and attachment bytes. They retain the records you deliberately kept, including old revisions and evidence in those records. Inspect exported content before sharing. An imported passage or finding can show that its private history is unavailable.

Choose **Back up project** and select a separate empty folder outside the project. The backup contains a SQLite snapshot, a checksummed manifest and the contents of the project's `managed` subfolder. Use regular files there. Linked folders, symbolic links and hard links are rejected. Keep the whole backup folder together.

The report lists missing managed files and external paths from recorded versions and recognizable paths in Data and Code summaries. For example, a summary line containing `managed/runs.csv` refers to a managed file. Back up external files separately. The backup process never reads them. External paths in imported or restored records remain unverified until you select the files on this computer for that project.

Choose **Restore backup**, select the backup and another empty folder. The app checks the database, manifest and file hashes before registering the new copy. The sidebar shows each project's folder so you can distinguish copies with the same title.

## Open the browser prototype

On Windows, double-click **Start Research.cmd**. The first launch installs dependencies if necessary and builds the app. A console window stays open while the local server runs. Press Ctrl+C in that window to stop it.

From a terminal, use Node.js 22.13 or later and run the following in the project directory.

```sh
npm ci
npm run dev
```

Open [the local workspace](http://127.0.0.1:4317/). Use `npm start` to serve an existing build. After editing the source, stop the server and use `npm run dev` to build again. Set `PORT` to use a different local port.

## Try the finite-size example

The first launch includes a project based on the [finite-size pilot](../experiments/finite-size/brief.md). Under **New project**, create a blank project or choose **Open a new finite-size example** for an independent copy. Opening and editing a project uses no AI services.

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
- If saving fails, keep the tab open. Use **Export** for the current project, then retry. If another tab saved a newer revision, choose **Reload latest** to review your options. **Export workspace** downloads all projects in this tab. Finish any open form before exporting. **Discard edits and reload** replaces this tab’s local changes with the saved workspace. A failed reload leaves your copy in place.
- A newer edit to the target node takes priority. The agent's unapplied reply is kept in History. If the browser closes during a run, reopen it to collect the result. If the server stops during a run, the app flags the interruption and does not repeat the calls.
