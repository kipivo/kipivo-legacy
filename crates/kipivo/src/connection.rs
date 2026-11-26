use crate::write_private_json;
use reqwest::{Client, RequestBuilder};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{fs, path::Path, time::Duration};
use uuid::Uuid;

const UNAVAILABLE: &str = "Local runner unavailable. Start it with kipivo serve.";

#[derive(Serialize, Deserialize)]
pub struct RunnerConnection {
    pub port: u16,
    pub token: String,
    // Older runners did not publish their process ID.
    pub pid: Option<u32>,
}

impl RunnerConnection {
    pub fn publish(&self, home: &Path) -> Result<(), String> {
        write_private_json(home, "runner", self)
    }

    fn read(home: &Path) -> Option<Self> {
        let file = fs::File::open(home.join("runner.json")).ok()?;
        let connection: Self = serde_json::from_reader(file).ok()?;
        (connection.port != 0
            && connection.token.len() == 64
            && connection
                .token
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
        .then_some(connection)
    }
}

pub struct RunnerClient {
    client: Client,
    url: String,
    host: String,
    token: String,
}

impl RunnerClient {
    pub fn discover(home: &Path) -> Result<Self, String> {
        let connection = RunnerConnection::read(home).ok_or(UNAVAILABLE)?;
        let host = format!("127.0.0.1:{}", connection.port);
        Ok(Self {
            client: Client::builder()
                .timeout(Duration::from_secs(5))
                .no_proxy()
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .map_err(|err| err.to_string())?,
            url: format!("http://{host}/v1/runs"),
            host,
            token: connection.token,
        })
    }

    async fn request<T: DeserializeOwned>(&self, request: RequestBuilder) -> Result<T, String> {
        let response = request
            .header("Host", &self.host)
            .bearer_auth(&self.token)
            .send()
            .await
            .map_err(|_| UNAVAILABLE)?;
        let status = response.status();
        if !status.is_success() {
            #[derive(Deserialize)]
            struct ErrorMessage {
                error: String,
            }
            let message = response
                .json::<ErrorMessage>()
                .await
                .map(|body| body.error)
                .unwrap_or_else(|_| "Could not reach the local runner.".into());
            return Err(format!(
                "Runner request failed ({}): {message}",
                status.as_u16()
            ));
        }
        response
            .json()
            .await
            .map_err(|_| "The local runner returned an invalid response.".into())
    }

    pub async fn submit_check(&self) -> Result<Uuid, String> {
        #[derive(Deserialize)]
        struct Submitted {
            id: Uuid,
        }
        let submitted: Submitted = self
            .request(
                self.client
                    .post(&self.url)
                    .json(&serde_json::json!({ "kind": "check" })),
            )
            .await?;
        Ok(submitted.id)
    }

    pub async fn detail<T: DeserializeOwned>(&self, id: Uuid) -> Result<T, String> {
        self.request(self.client.get(format!("{}/{id}", self.url)))
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_legacy_connection_and_rejects_invalid_discovery() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("runner.json");
        let token = "ab".repeat(32);
        fs::write(
            &path,
            serde_json::json!({"token":token, "port":1234}).to_string(),
        )
        .unwrap();
        assert_eq!(RunnerConnection::read(dir.path()).unwrap().pid, None);
        for invalid in [
            serde_json::json!({"port": 0, "token":token}),
            serde_json::json!({"port": 65536, "token":token}),
            serde_json::json!({"port": 1, "token":token.to_uppercase()}),
            serde_json::json!({"port": 1, "token":"ab"}),
        ] {
            fs::write(&path, invalid.to_string()).unwrap();
            assert!(RunnerConnection::read(dir.path()).is_none());
        }
    }
}
