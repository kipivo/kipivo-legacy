use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use kipivo::{
    await_device_grant, build_http_client, clear_credentials, fetch_session, read_credentials,
    save_credentials, sign_out, start_device_flow, DEVICE_GRANT_TYPE,
};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Default)]
struct Login {
    attempts: Vec<Instant>,
    signed_out: bool,
}

async fn code(Json(input): Json<Value>) -> Json<Value> {
    assert_eq!(input, json!({"client_id": "kipivo-cli"}));
    Json(json!({
        "device_code":"device", "user_code":"A+B", "verification_uri":"https://kipivo.example/device",
        "expires_in":60, "interval":1
    }))
}

type Session = Arc<Mutex<Login>>;

async fn token(
    State(session): State<Session>,
    Json(input): Json<Value>,
) -> (StatusCode, Json<Value>) {
    assert_eq!(
        input,
        json!({
            "client_id": "kipivo-cli", "grant_type": DEVICE_GRANT_TYPE, "device_code": "device"
        })
    );
    let mut login = session.lock().unwrap();
    login.attempts.push(Instant::now());
    match login.attempts.len() {
        1 => (
            StatusCode::BAD_REQUEST,
            Json(json!({"error":"authorization_pending"})),
        ),
        2 => (StatusCode::BAD_REQUEST, Json(json!({"error":"slow_down"}))),
        _ => (
            StatusCode::OK,
            Json(json!({"access_token":"session-token", "expires_in":3600})),
        ),
    }
}

async fn get_session(State(login): State<Session>, headers: HeaderMap) -> Json<Value> {
    assert_eq!(
        headers.get("authorization").unwrap(),
        "Bearer session-token"
    );
    if login.lock().unwrap().signed_out {
        Json(Value::Null)
    } else {
        Json(json!({"user":{"id":"1","name":"Ada","email":"ada@example.org"}}))
    }
}

async fn logout(State(login): State<Session>, headers: HeaderMap) -> StatusCode {
    assert_eq!(
        headers.get("authorization").unwrap(),
        "Bearer session-token"
    );
    login.lock().unwrap().signed_out = true;
    StatusCode::OK
}

#[tokio::test]
async fn logs_in_with_backoff_and_expires_at_then_reads_and_revokes_the_session() {
    let login = Session::default();
    let app = Router::new()
        .route("/api/auth/device/code", post(code))
        .route("/api/auth/device/token", post(token))
        .route("/api/auth/get-session", get(get_session))
        .route("/api/auth/sign-out", post(logout))
        .with_state(login.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let server = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let client = build_http_client().unwrap();
    let code = start_device_flow(&client, &origin).await.unwrap();
    assert_eq!(
        code.approval_url().unwrap(),
        "https://kipivo.example/device?user_code=A%2BB"
    );
    let grant = await_device_grant(&client, &origin, &code).await.unwrap();
    let attempts = &login.lock().unwrap().attempts.clone();
    assert_eq!(attempts.len(), 3);
    assert!(attempts[1] - attempts[0] >= Duration::from_secs(1));
    assert!(attempts[2] - attempts[1] >= Duration::from_secs(6));
    let expires = chrono::DateTime::parse_from_rfc3339(grant.expires_at.as_ref().unwrap()).unwrap();
    assert!(expires > chrono::Utc::now());
    let dir = tempfile::tempdir().unwrap();
    let home = dir.path().join("state");
    save_credentials(&home, &grant).unwrap();
    assert_eq!(read_credentials(&home).unwrap(), grant);
    let user = fetch_session(&client, &origin, &grant.access_token)
        .await
        .unwrap()
        .unwrap()
        .user;
    assert_eq!(user.name, "Ada");
    sign_out(&client, &origin, &grant.access_token).await;
    assert!(fetch_session(&client, &origin, &grant.access_token)
        .await
        .unwrap()
        .is_none());
    assert!(clear_credentials(&home));
    server.abort();
}
