use kipivo_runner::{RunDetails, RunSummary, RunnerHistory};
use tauri::State;

#[tauri::command(async)]
pub fn list_runs(history: State<'_, RunnerHistory>) -> Result<Vec<RunSummary>, String> {
    history.list()
}

#[tauri::command(async)]
pub fn get_run(
    history: State<'_, RunnerHistory>,
    id: String,
) -> Result<Option<RunDetails>, String> {
    history.get(&id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kipivo_runner::RunStore;
    use tauri::Manager;

    #[test]
    fn commands_read_live_and_offline_run_history() {
        let directory = tempfile::tempdir().unwrap();
        let home = directory.path().join("state");
        let app = tauri::test::mock_app();
        app.manage(RunnerHistory::new(&home));
        assert!(list_runs(app.state()).unwrap().is_empty());
        assert!(get_run(app.state(), "missing".into()).unwrap().is_none());
        assert!(!home.exists());

        let store = RunStore::open_read_write(&home).unwrap();
        let id = store.submit().unwrap();
        store.start(&id).unwrap();
        store.append_log(&id, "runner output\n").unwrap();
        let list = list_runs(app.state()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, id);
        assert_eq!(list[0].status, "running");
        store.finish(&id, Some(0), None).unwrap();
        drop(store);

        let detail = get_run(app.state(), id).unwrap().unwrap();
        assert_eq!(detail.summary.status, "succeeded");
        assert_eq!(detail.logs, "runner output\n");
    }
}
