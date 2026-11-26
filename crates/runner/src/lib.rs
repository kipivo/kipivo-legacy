mod check;
mod history;
mod schema;
mod store;

pub use check::{assert_kipivo_root, execute_check};
pub use history::RunnerHistory;
pub use store::{RunStore, StoreError};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub id: String,
    pub kind: String,
    pub status: String,
    pub created_at: String,
    pub started_at: Option<String>,
    pub finished_at: Option<String>,
    pub exit_code: Option<i32>,
    pub error: Option<String>,
    pub log_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunDetails {
    #[serde(flatten)]
    pub summary: RunSummary,
    pub logs: String,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "type")]
pub enum RunnerEvent {
    #[serde(rename = "snapshot")]
    Snapshot { runs: Vec<RunSummary> },
    #[serde(rename = "run.updated")]
    Updated { run: RunSummary },
    #[serde(rename = "run.log")]
    Log {
        id: String,
        seq: u64,
        chunk: String,
        truncated: bool,
    },
}
