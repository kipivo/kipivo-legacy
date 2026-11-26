mod server;

use clap::{error::ErrorKind, ArgAction, CommandFactory, Parser, Subcommand};
use kipivo::{
    await_device_grant, build_http_client, clear_credentials, default_home, fetch_session,
    normalize_origin, read_credentials, save_credentials, sign_out, start_device_flow,
    RunnerClient,
};
use kipivo_runner::{RunDetails, RunnerHistory};
use napi::Result as NapiResult;
use napi_derive::napi;
use std::{env, ffi::OsString, sync::OnceLock};
use tokio::sync::watch;
use uuid::{Uuid, Variant};

#[derive(Debug, Parser)]
#[command(
    name = "kipivo",
    version,
    disable_version_flag = true,
    disable_help_subcommand = true,
    about = "Kipivo native CLI and local runner"
)]
struct Cli {
    #[arg(short = 'v', long, action = ArgAction::Version, help = "Print the version")]
    version: Option<bool>,
    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Sign in using device authorization
    Login {
        #[arg(long)]
        origin: Option<String>,
    },
    /// Show the currently signed-in account
    Whoami,
    /// Sign out and clear stored CLI credentials
    Logout,
    /// Start the local runner from the Kipivo repository
    Serve {
        #[arg(long, default_value_t = 4310)]
        port: u16,
    },
    /// Submit a task to the local runner
    Run {
        #[command(subcommand)]
        task: Task,
    },
    /// List recorded local runner executions
    List,
    /// Show the run status and result
    Status {
        #[arg(value_parser = run_id)]
        id: Uuid,
    },
    /// Print collected run logs
    Logs {
        #[arg(value_parser = run_id)]
        id: Uuid,
    },
}

#[derive(Debug, Subcommand)]
enum Task {
    /// Submit the repository check
    Check,
}

// Match the UUID syntax and variant accepted by @kipivo/runtime/runs.
pub(crate) fn run_id(value: &str) -> Result<Uuid, String> {
    let id = Uuid::try_parse(value).map_err(|_| "Invalid run ID.")?;
    if value.len() != 36
        || !(id.is_nil()
            || id.is_max()
            || (id.get_variant() == Variant::RFC4122 && (1..=8).contains(&id.get_version_num())))
    {
        return Err("Invalid run ID.".into());
    }
    Ok(id)
}

async fn run(cli: Cli, shutdown: Option<watch::Receiver<bool>>) -> Result<(), String> {
    let home = default_home();
    match cli.command {
        Commands::Login { origin } => {
            let origin = normalize_origin(origin.as_deref())?;
            let client = build_http_client()?;
            let code = start_device_flow(&client, &origin).await?;
            println!(
                "Open this URL in your browser to sign in:\n  {}",
                code.approval_url()?
            );
            println!(
                "\nOr visit {} and enter code: {}",
                code.verification_uri, code.user_code
            );
            println!("Waiting for approval…");
            let stored = await_device_grant(&client, &origin, &code).await?;
            save_credentials(&home, &stored)?;
            match fetch_session(&client, &origin, &stored.access_token).await {
                Ok(Some(session)) => println!(
                    "Signed in as {} ({}) at {}.",
                    session.user.name, session.user.email, session.origin
                ),
                _ => println!("Signed in at {origin}."),
            }
        }
        Commands::Whoami => {
            let missing = "Not signed in. Run `kipivo login`.";
            let stored = read_credentials(&home).ok_or(missing)?;
            let session =
                fetch_session(&build_http_client()?, &stored.origin, &stored.access_token)
                    .await?
                    .ok_or(missing)?;
            println!(
                "{} <{}> ({})",
                session.user.name, session.user.email, session.origin
            );
        }
        Commands::Logout => {
            if let Some(stored) = read_credentials(&home) {
                if let Ok(client) = build_http_client() {
                    sign_out(&client, &stored.origin, &stored.access_token).await;
                }
                if !clear_credentials(&home) {
                    return Err("Could not clear local credentials.".into());
                }
                println!("Signed out.");
            } else {
                println!("Already signed out.");
            }
        }
        Commands::Serve { port } => {
            server::serve(
                &home,
                env::current_dir().map_err(|e| e.to_string())?,
                port,
                shutdown,
            )
            .await?;
        }
        Commands::Run { task: Task::Check } => {
            println!("{}", RunnerClient::discover(&home)?.submit_check().await?);
        }
        Commands::List => {
            let runs = RunnerHistory::new(home).list()?;
            println!(
                "{}",
                serde_json::to_string_pretty(&runs).map_err(|e| e.to_string())?
            );
        }
        Commands::Status { id } | Commands::Logs { id } => {
            let detail: RunDetails = RunnerClient::discover(&home)?.detail(id).await?;
            if detail.summary.id != id.to_string() {
                return Err("The local runner returned a different run.".into());
            }
            if matches!(cli.command, Commands::Logs { .. }) {
                print!("{}", detail.logs);
            } else {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&detail.summary).map_err(|e| e.to_string())?
                );
            }
        }
    }
    Ok(())
}

// clap also accepts joined options and a version flag before trailing arguments.
fn compatible_syntax(args: &[OsString]) -> bool {
    if args.last().is_some_and(|a| a == "--help" || a == "-h") || args.len() <= 1 {
        return true;
    }
    if args
        .iter()
        .any(|a| a == "--version" || a == "-v" || a == "--")
    {
        return false;
    }
    match args[0].to_str() {
        Some("serve") => {
            matches!(&args[1..], [flag, port] if flag == "--port" && port.as_encoded_bytes().iter().all(u8::is_ascii_digit))
        }
        Some("login") => matches!(&args[1..], [flag, _] if flag == "--origin"),
        _ => true,
    }
}

pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

pub async fn execute(argv: Vec<OsString>, shutdown: Option<watch::Receiver<bool>>) -> u8 {
    let args = if argv.len() > 1 { &argv[1..] } else { &[] };
    if args.is_empty() {
        let _ = Cli::command().print_help();
        return 0;
    }
    if !compatible_syntax(args) {
        eprintln!("Invalid arguments. Run `kipivo --help` for usage.");
        return 1;
    }
    let cli = match Cli::try_parse_from(argv) {
        Ok(cli) => cli,
        Err(error) if error.kind() == ErrorKind::DisplayVersion => {
            println!("{}", version());
            return 0;
        }
        Err(error) => {
            let success = !error.use_stderr();
            let _ = error.print();
            return if success { 0 } else { 1 };
        }
    };
    let code = match run(cli, shutdown).await {
        Ok(()) => 0,
        Err(message) => {
            eprintln!("{message}");
            1
        }
    };
    let _ = std::io::Write::flush(&mut std::io::stdout());
    let _ = std::io::Write::flush(&mut std::io::stderr());
    code
}

fn shutdown_channel() -> &'static watch::Sender<bool> {
    static SHUTDOWN: OnceLock<watch::Sender<bool>> = OnceLock::new();
    SHUTDOWN.get_or_init(|| watch::channel(false).0)
}

#[napi(js_name = "version")]
pub fn napi_version() -> String {
    version().to_owned()
}

#[napi]
pub fn request_shutdown() {
    shutdown_channel().send_replace(true);
}

#[napi]
pub async fn run_cli(args: Vec<String>) -> NapiResult<u8> {
    let tx = shutdown_channel();
    tx.send_replace(false);
    let rx = tx.subscribe();
    let mut argv = Vec::with_capacity(args.len() + 1);
    argv.push(OsString::from("kipivo"));
    argv.extend(args.into_iter().map(OsString::from));
    Ok(execute(argv, Some(rx)).await)
}
