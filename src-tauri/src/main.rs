#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod providers;
mod storage;

use storage::{BackupReport, Document, Hit, Location, Preview, Project, Storage};
use storage::{FileState, FileVersion};
use tauri::{AppHandle, Manager};

// Keep opening files, waiting for SQLite locks and writing transactions off the UI thread.
async fn run<T: Send + 'static>(
    app: AppHandle,
    action: impl FnOnce(&Storage) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || action(app.state::<Storage>().inner()))
        .await
        .map_err(|_| {
            "The project operation was interrupted. Check the project and try again.".to_string()
        })?
}

#[tauri::command]
async fn codex_quota(app: AppHandle) -> Result<Vec<providers::Window>, String> {
    run(app, |_| Ok(providers::quota())).await
}
#[tauri::command]
async fn list_providers(app: AppHandle) -> Result<Vec<providers::Status>, String> {
    run(app, Storage::provider_list).await
}

#[tauri::command]
async fn refresh_providers(app: AppHandle) -> Result<Vec<providers::Status>, String> {
    run(app, |store| {
        providers::refresh();
        store.provider_list()
    })
    .await
}

#[tauri::command]
async fn provider_account(
    app: AppHandle,
    provider: String,
    action: String,
) -> Result<String, String> {
    run(app, move |store| {
        if matches!(action.as_str(), "login" | "logout") {
            store.change_session(&provider)?;
        }
        providers::account(&provider, &action)
    })
    .await
}

#[tauri::command]
async fn role_defaults(app: AppHandle, id: String) -> Result<storage::Defaults, String> {
    run(app, move |store| store.roles(&id)).await
}

#[tauri::command]
async fn set_role(
    app: AppHandle,
    id: String,
    role: String,
    choice: Option<String>,
) -> Result<(), String> {
    run(app, move |store| store.set_role(id, role, choice)).await
}

#[tauri::command]
async fn edit_provider(
    app: AppHandle,
    change: storage::ProviderEdit,
) -> Result<Vec<providers::Status>, String> {
    run(app, move |store| store.edit_provider(change)).await
}

#[tauri::command]
async fn preview_draft(
    app: AppHandle,
    brief: storage::Brief,
    model: String,
    scenario: String,
) -> Result<storage::DraftPreview, String> {
    run(app, move |store| {
        store.preview_draft(brief, model, scenario)
    })
    .await
}

#[tauri::command]
async fn generate_draft(app: AppHandle, id: String) -> Result<storage::Outline, String> {
    run(app, move |store| store.generate_draft(id)).await
}

#[tauri::command]
async fn discard_draft(app: AppHandle, id: String) -> Result<(), String> {
    run(app, move |store| store.discard_draft(&id)).await
}

#[tauri::command]
async fn approve_draft(
    app: AppHandle,
    id: String,
    folder: String,
    outline: storage::Outline,
) -> Result<Project, String> {
    run(app, move |store| store.approve_draft(id, folder, outline)).await
}

#[tauri::command]
async fn list_projects(app: AppHandle) -> Result<Vec<Location>, String> {
    run(app, Storage::list).await
}

#[tauri::command]
async fn create_project(
    app: AppHandle,
    folder: String,
    title: String,
    question: String,
) -> Result<Project, String> {
    run(app, move |store| store.create(folder, title, question)).await
}

#[tauri::command]
async fn open_project(app: AppHandle, id: String) -> Result<Project, String> {
    run(app, move |store| store.open(id)).await
}

#[tauri::command]
async fn locate_project(app: AppHandle, id: String, folder: String) -> Result<Project, String> {
    run(app, move |store| store.locate(id, folder)).await
}

#[tauri::command]
async fn save_question(
    app: AppHandle,
    id: String,
    revision: i64,
    question: String,
) -> Result<Project, String> {
    run(app, move |store| store.save(id, revision, question)).await
}

#[tauri::command]
async fn save_document(
    app: AppHandle,
    id: String,
    revision: i64,
    document: Document,
) -> Result<Project, String> {
    run(app, move |store| {
        store.save_document(id, revision, document)
    })
    .await
}

#[tauri::command]
async fn work_preview(
    app: AppHandle,
    id: String,
    revision: i64,
    scope: storage::WorkScope,
    settings: Option<storage::Settings>,
    save_digest: Option<String>,
) -> Result<storage::WorkPreview, String> {
    run(app, move |store| {
        store.work_preview(id, revision, scope, settings, save_digest)
    })
    .await
}

#[tauri::command]
async fn start_simulation(
    app: AppHandle,
    id: String,
    scope: storage::WorkScope,
    digest: String,
) -> Result<storage::Run, String> {
    run(app, move |store| store.start_simulation(id, scope, digest)).await
}

#[tauri::command]
async fn wait_for_reply(
    app: AppHandle,
    id: String,
    run_id: String,
    attempt: usize,
) -> Result<(), String> {
    let pending = run(app, move |store| store.pending_reply(&id, &run_id, attempt)).await?;
    // No storage lock or blocking thread is held during the provider call.
    // A canceled sender may close. Delivery rechecks ownership either way.
    if let Some(mut completion) = pending {
        let _ = completion.wait_for(|ready| *ready).await;
    }
    Ok(())
}

#[tauri::command]
async fn advance_simulation(
    app: AppHandle,
    id: String,
    run_id: String,
    attempt: usize,
) -> Result<Option<storage::Progress>, String> {
    run(app, move |store| {
        if store.pending_reply(&id, &run_id, attempt)?.is_some() {
            return Ok(None);
        }
        store.advance_simulation(id, run_id, attempt).map(Some)
    })
    .await
}

#[tauri::command]
async fn decide_plan(
    app: AppHandle,
    id: String,
    run_id: String,
    assignments: Option<std::collections::BTreeMap<String, String>>,
) -> Result<storage::Run, String> {
    run(app, move |s| s.decide_plan(id, run_id, assignments)).await
}

#[tauri::command]
async fn stop_run(app: AppHandle, id: String, run_id: String) -> Result<storage::Run, String> {
    run(app, move |store| store.stop_run(id, run_id)).await
}

#[tauri::command]
async fn run_history(app: AppHandle, id: String) -> Result<Vec<storage::Run>, String> {
    run(app, move |store| store.run_history(id)).await
}

#[tauri::command]
async fn review_reminders(app: AppHandle, id: String) -> Result<Vec<serde_json::Value>, String> {
    run(app, move |s| s.reminders(id)).await
}

#[tauri::command]
async fn compare_evidence(
    app: AppHandle,
    id: String,
    run_id: String,
    task_id: String,
    finding_id: Option<String>,
) -> Result<storage::EvidenceReview, String> {
    run(app, move |store| {
        store.compare_evidence(id, run_id, task_id, finding_id)
    })
    .await
}

#[tauri::command]
async fn promote_result(
    app: AppHandle,
    id: String,
    run_id: String,
    task_id: String,
    reviewed_changes: Option<String>,
) -> Result<storage::Progress, String> {
    run(app, move |store| {
        store.promote_result(id, run_id, task_id, reviewed_changes)
    })
    .await
}

#[tauri::command]
async fn search_project(app: AppHandle, id: String, text: String) -> Result<Vec<Hit>, String> {
    run(app, move |store| store.search(id, text)).await
}

#[tauri::command]
async fn rebuild_index(app: AppHandle, id: String) -> Result<(), String> {
    run(app, move |store| store.rebuild_index(id)).await
}

#[tauri::command]
async fn preview_import(app: AppHandle, source: String) -> Result<Vec<Preview>, String> {
    run(app, move |store| store.preview(source)).await
}

#[tauri::command]
async fn import_project(
    app: AppHandle,
    source: String,
    selection: String,
    folder: String,
) -> Result<Project, String> {
    run(app, move |store| store.import(source, selection, folder)).await
}

#[tauri::command]
async fn finding_handoff(
    app: AppHandle,
    record: storage::Handoff,
    destination: Option<String>,
    approved: Option<String>,
) -> Result<String, String> {
    run(app, move |s| s.handoff(record, destination, approved)).await
}
#[tauri::command]
async fn export_project(app: AppHandle, id: String, destination: String) -> Result<(), String> {
    run(app, move |store| store.export(id, destination)).await
}

#[tauri::command]
async fn backup_project(
    app: AppHandle,
    id: String,
    folder: String,
) -> Result<BackupReport, String> {
    run(app, move |store| store.backup(id, folder)).await
}

#[tauri::command]
async fn restore_project(
    app: AppHandle,
    source: String,
    folder: String,
) -> Result<Project, String> {
    run(app, move |store| store.restore(source, folder)).await
}

#[tauri::command]
async fn record_input(app: AppHandle, id: String, path: String) -> Result<FileVersion, String> {
    run(app, move |store| store.record_input(id, path)).await
}

#[tauri::command]
async fn check_inputs(
    app: AppHandle,
    id: String,
    paths: Vec<String>,
) -> Result<Vec<FileState>, String> {
    run(app, move |store| store.check_inputs(id, paths)).await
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let directory = match std::env::var_os("R3LEMMA_DATA") {
                Some(path) if !path.is_empty() => path.into(),
                _ => app.path().app_local_data_dir()?,
            };
            app.manage(Storage::new(directory));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            role_defaults,
            set_role,
            codex_quota,
            list_providers,
            refresh_providers,
            provider_account,
            edit_provider,
            preview_draft,
            generate_draft,
            discard_draft,
            approve_draft,
            create_project,
            open_project,
            locate_project,
            save_question,
            save_document,
            work_preview,
            start_simulation,
            wait_for_reply,
            advance_simulation,
            decide_plan,
            stop_run,
            run_history,
            review_reminders,
            compare_evidence,
            promote_result,
            search_project,
            rebuild_index,
            preview_import,
            import_project,
            finding_handoff,
            export_project,
            backup_project,
            restore_project,
            record_input,
            check_inputs,
        ])
        .run(tauri::generate_context!())
        .expect("Could not start the desktop workspace");
}
