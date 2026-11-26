use std::{env, process::ExitCode};

#[tokio::main]
async fn main() -> ExitCode {
    ExitCode::from(kipivo_cli::execute(env::args_os().collect(), None).await)
}
