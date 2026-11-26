use axum::{
    body::{to_bytes, Body},
    extract::{Path as RoutePath, Request, State},
    http::{header, HeaderValue, StatusCode},
    middleware::{self, Next},
    response::{
        sse::{Event, KeepAlive},
        IntoResponse, Response, Sse,
    },
    routing::get,
    Json, Router,
};
use futures_util::{stream, StreamExt};
use kipivo::RunnerConnection;
use kipivo_runner::{assert_kipivo_root, execute_check, RunStore, StoreError};
use serde_json::{json, Value};
use std::{
    fs,
    future::{Future, IntoFuture},
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::{net::TcpListener, sync::watch};
use tokio_util::task::TaskTracker;
use uuid::Uuid;

const INSTANCE: &str = "x-kipivo-runner-instance";
const LOG_SEQUENCE: &str = "x-kipivo-run-log-sequence";
const MAX_BODY: usize = 4096;

struct Runner {
    store: RunStore,
    repo: PathBuf,
    host: String,
    authorization: Vec<u8>,
    instance: HeaderValue,
    stopping: watch::Sender<bool>,
    checks: TaskTracker,
}

type App = Arc<Runner>;

pub async fn serve(
    home: &Path,
    repo: PathBuf,
    port: u16,
    external_shutdown: Option<watch::Receiver<bool>>,
) -> Result<(), String> {
    let shutdown: std::pin::Pin<Box<dyn Future<Output = ()> + Send>> = match external_shutdown {
        Some(mut rx) => Box::pin(async move {
            let _ = rx.wait_for(|stopping| *stopping).await;
        }),
        None => Box::pin(shutdown_signal().map_err(|err| err.to_string())?),
    };
    assert_kipivo_root(&repo)?;
    let listener = TcpListener::bind(("127.0.0.1", port))
        .await
        .map_err(|err| format!("Could not bind local runner: {err}"))?;
    let address = listener.local_addr().map_err(|err| err.to_string())?;
    let store = RunStore::open_read_write(home)?;
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| format!("Could not generate runner token: {e}"))?;
    let token: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    let runner = Arc::new(Runner {
        store,
        repo,
        host: address.to_string(),
        authorization: format!("Bearer {token}").into_bytes(),
        instance: Uuid::new_v4()
            .to_string()
            .parse()
            .expect("UUID is a valid header value"),
        stopping: watch::channel(false).0,
        checks: TaskTracker::new(),
    });
    let router = Router::new()
        .route("/v1/runs", get(list).post(submit))
        .route("/v1/runs/events", get(events))
        .route("/v1/runs/{id}", get(detail))
        .fallback(not_found)
        .method_not_allowed_fallback(not_found)
        .layer(middleware::from_fn_with_state(runner.clone(), authorize))
        .with_state(runner.clone());

    RunnerConnection {
        port: address.port(),
        token,
        pid: Some(std::process::id()),
    }
    .publish(home)?;
    println!("Kipivo runner listening on {address}");
    let mut http_shutdown = runner.stopping.subscribe();
    let server = axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            let _ = http_shutdown.wait_for(|stopping| *stopping).await;
        })
        .into_future();
    tokio::pin!(server);
    let result = tokio::select! {
        result = &mut server => result,
        () = shutdown => {
            runner.stopping.send_replace(true);
            // A client can leave a partially uploaded HTTP request open.
            tokio::time::timeout(Duration::from_secs(2), &mut server).await.unwrap_or(Ok(()))
        }
    };
    runner.stopping.send_replace(true);
    runner.checks.close();
    runner.checks.wait().await;
    // Keep the state directory lock until the discovery file has been removed.
    match fs::remove_file(home.join("runner.json")) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            return Err(format!("Could not remove runner.json: {e}"))
        }
        _ => {}
    }
    result.map_err(|e| e.to_string())
}

#[cfg(unix)]
fn shutdown_signal() -> std::io::Result<impl Future<Output = ()>> {
    use tokio::signal::unix::{signal, SignalKind};
    let mut interrupt = signal(SignalKind::interrupt())?;
    let mut terminate = signal(SignalKind::terminate())?;
    Ok(async move {
        tokio::select! { _ = interrupt.recv() => (), _ = terminate.recv() => () }
    })
}

#[cfg(windows)]
fn shutdown_signal() -> std::io::Result<impl Future<Output = ()>> {
    use tokio::signal::windows::{ctrl_break, ctrl_c};
    let mut interrupt = ctrl_c()?;
    let mut terminate = ctrl_break()?;
    Ok(async move {
        tokio::select! { _ = interrupt.recv() => (), _ = terminate.recv() => () }
    })
}

fn error(status: StatusCode, message: &str) -> Response {
    (status, Json(json!({ "error": message }))).into_response()
}

async fn not_found() -> Response {
    error(StatusCode::NOT_FOUND, "not found")
}

async fn authorize(State(runner): State<App>, request: Request, next: Next) -> Response {
    let mut hosts = request.headers().get_all(header::HOST).iter();
    let host = hosts.next().map(HeaderValue::as_bytes);
    let mut auth = request.headers().get_all(header::AUTHORIZATION).iter();
    let supplied = auth.next().map(HeaderValue::as_bytes).unwrap_or_default();
    let mut response = if host != Some(runner.host.as_bytes())
        || hosts.next().is_some()
        || request
            .uri()
            .authority()
            .is_some_and(|a| a.as_str() != runner.host)
    {
        not_found().await
    } else if auth.next().is_some() || !bool::from(runner.authorization.ct_eq(supplied)) {
        error(StatusCode::UNAUTHORIZED, "unauthorized")
    } else if *runner.stopping.borrow() {
        error(StatusCode::SERVICE_UNAVAILABLE, "runner is stopping")
    } else if request
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|h| h.to_str().ok()?.parse::<u64>().ok())
        .is_some_and(|n| n > MAX_BODY as u64)
    {
        error(StatusCode::PAYLOAD_TOO_LARGE, "request body is too large")
    } else {
        // Apply the same limit to streamed bodies on every route, including reads.
        let (parts, body) = request.into_parts();
        let mut stopping = runner.stopping.subscribe();
        let bytes = tokio::select! {
            _ = stopping.wait_for(|value| *value) => Err(error(StatusCode::SERVICE_UNAVAILABLE, "runner is stopping")),
            result = to_bytes(body, MAX_BODY) => result.map_err(|_| error(StatusCode::PAYLOAD_TOO_LARGE, "request body is too large")),
        };
        let mut authorized = match bytes {
            Ok(_) if parts.method == axum::http::Method::HEAD => not_found().await,
            Ok(bytes) => {
                next.run(Request::from_parts(parts, Body::from(bytes)))
                    .await
            }
            Err(response) => response,
        };
        authorized
            .headers_mut()
            .insert(INSTANCE, runner.instance.clone());
        authorized
    };
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn store_failure(cause: String) -> Response {
    eprintln!("Local runner storage error: {cause}");
    error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "could not read or update run history",
    )
}

async fn list(State(runner): State<App>) -> Response {
    match runner.store.list() {
        Ok(runs) => Json(runs).into_response(),
        Err(cause) => store_failure(cause),
    }
}

async fn detail(State(runner): State<App>, RoutePath(id): RoutePath<String>) -> Response {
    if super::run_id(&id).is_err() {
        return not_found().await;
    }
    match runner.store.get(&id) {
        Ok(Some((detail, sequence))) => {
            let mut response = Json(detail).into_response();
            let sequence = HeaderValue::from(sequence);
            response
                .headers_mut()
                .insert(LOG_SEQUENCE, sequence.clone());
            response
                .headers_mut()
                .insert("x-kipivo-runner-log-seq", sequence);
            response
        }
        Ok(None) => not_found().await,
        Err(cause) => store_failure(cause),
    }
}

async fn submit(State(runner): State<App>, body: axum::body::Bytes) -> Response {
    if serde_json::from_slice::<Value>(&body).ok() != Some(json!({ "kind": "check" })) {
        return error(StatusCode::BAD_REQUEST, "invalid check");
    }
    // Serialize acceptance with the transition to stopping, including task registration.
    let stopping = runner.stopping.borrow();
    if *stopping {
        return error(StatusCode::SERVICE_UNAVAILABLE, "runner is stopping");
    }
    let id = match runner.store.submit() {
        Ok(id) => id,
        Err(StoreError::ActiveRun) => {
            return error(StatusCode::CONFLICT, "a check is already running")
        }
        Err(cause) => return store_failure(cause.to_string()),
    };
    let job = execute_check(
        runner.store.clone(),
        id.clone(),
        runner.repo.clone(),
        Duration::from_secs(300),
        runner.stopping.subscribe(),
    );
    runner.checks.spawn(async move {
        if let Err(cause) = job.await {
            eprintln!("Check execution failed: {cause}");
        }
    });
    (StatusCode::ACCEPTED, Json(json!({ "id": id }))).into_response()
}

async fn events(State(runner): State<App>) -> Response {
    let (snapshot, receiver) = match runner.store.subscribe() {
        Ok(Some(subscription)) => subscription,
        Ok(None) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                "too many event subscribers",
            )
        }
        Err(cause) => return store_failure(cause),
    };
    let first = tokio_stream::once(Event::default().json_data(snapshot));
    let updates = stream::unfold(
        (receiver, runner.stopping.subscribe()),
        |(mut events, mut stopping)| async move {
            // A lagged subscriber reconnects for a fresh snapshot.
            let event = tokio::select! {
                biased;
                _ = stopping.wait_for(|value| *value) => return None,
                next = events.recv() => next.ok()?,
            };
            Some((Event::default().json_data(event), (events, stopping)))
        },
    );
    let mut response = Sse::new(first.chain(updates))
        .keep_alive(
            KeepAlive::new()
                .interval(Duration::from_secs(15))
                .text("heartbeat"),
        )
        .into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    );
    response
}
