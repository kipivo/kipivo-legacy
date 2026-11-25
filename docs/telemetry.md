# API telemetry

## Product events

The API adds a `telemetry.event` field to its existing structured request log for selected successful writes, whether called over RPC (`/rpc`) or REST (`/api/v1`). There is no separate analytics service or event stream. For optional browser traffic metrics, see [Cloudflare Web Analytics](architecture.md#web-and-public-api).

| Event                      | What it counts                                                                                                                                  |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `install.completed`        | The first administrator was created and installation was closed. Checking setup status or attempting installation after closure does not count. |
| `settings.personal_saved`  | Personal settings were saved.                                                                                                                   |
| `settings.directory_saved` | Instance directory settings were saved.                                                                                                         |
| `settings.email_saved`     | Instance email delivery settings were saved. No sender or provider credentials are included.                                                    |
| `account.role_set`         | The account service successfully set another account's role.                                                                                    |

The API records these events only after the write service reports success. Reads, invalid requests, access denials, and failed writes have no `telemetry` field. A successful save or role assignment can count even if the submitted value equals the stored value. These are counts of log records, not unique users, changed values, or client acknowledgements.

## Query the logs

Use the `api` service logs for the environment and time range you want. For example, given raw structured API log lines in `api.jsonl` (the API emits JSON in production), count events by name with:

```sh
jq -Rr 'fromjson? | objects | select(.service == "api") | .telemetry.event // empty' api.jsonl |
  sort | uniq -c
```

To inspect installation completions without printing the rest of the request log:

```sh
jq -Rc 'fromjson? | objects | select(.service == "api" and .telemetry.event == "install.completed") |
  {timestamp, event: .telemetry.event, status}' api.jsonl
```

Add a filter such as `select(.status >= 200 and .status < 300)` if you want to count only requests with a successful HTTP response as well as a successful write. The write is recorded before the response is delivered.

## Privacy and limits

`telemetry` contains only a fixed event name: no IDs, settings values, role values, credentials, or other payload data. This is not a guarantee about the full request log. Normal request metadata (such as the request ID or REST path) and the existing `access` audit field for role changes are separate and unchanged. Limit access to raw logs and project only the fields needed for analysis.

Telemetry has the same retention and delivery limits as request logs. It is not stored with the database transaction; a committed write can be missing from logs, and repeated successful requests count separately. Do not use these counts as a complete audit trail or a source of truth for current state.

Use the [administrator audit log](admin.md#audit-log) for the database-backed record of role changes and instance configuration saves.

## Runtime metrics

Set `METRICS_TOKEN` on the API service to enable `GET /metrics` on its private listener. A scrape must send the token in the `Authorization: Bearer` header. The route returns `404` without configuration and `401` for a missing or invalid credential. The public gateway returns `404` for this path. Use a dedicated random token and store it in both the API service and scraper secret stores. The API skips request logging for this route.

Configure a Prometheus target for each API replica on the private network. This example uses private replica addresses and a mounted scraper secret.

```yaml
scrape_configs:
  - job_name: kipivo-api
    metrics_path: /metrics
    authorization:
      type: Bearer
      credentials_file: /run/secrets/kipivo_metrics_token
    static_configs:
      - targets: ["api-1:3001", "api-2:3001"]
```

| Metric                                                    | Type      | What it measures                                                                                                                                                                                                                                                                   |
| --------------------------------------------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kipivo_board_watch_requests{scope}`                      | Gauge     | Watch requests on a replica, from the initial revision and access check through completion or cancellation. Scope is `personal` or `team`.                                                                                                                                         |
| `kipivo_board_notifications_degraded_total{scope,reason}` | Counter   | Watches that used database checks because Redis was unconfigured (`redis_unconfigured`), a subscription failed (`redis_subscribe_failed`), or the replica reached its waiter limit (`watch_capacity`). A failed publish increments `redis_publish_failed` on the writer's replica. |
| `kipivo_board_notification_confirmation_seconds{scope}`   | Histogram | Time from receiving a Redis signal on the watching replica to confirming a newer revision in the database, with access checked again. Watches without a signal or a confirmed change do not add a sample.                                                                          |
| `kipivo_background_job_results_total{worker,outcome}`     | Counter   | Job outcomes and poll failures observed on a replica. See the worker labels below.                                                                                                                                                                                                 |
| `kipivo_background_queue_oldest_seconds{worker}`          | Gauge     | Age in seconds of the oldest pending job, including scheduled retries and claimed jobs. Expired email jobs remain visible until a worker settles them. Zero means there are no pending jobs.                                                                                       |
| `kipivo_background_queue_read_success{worker}`            | Gauge     | `1` if a replica obtained the queue age and `0` if the query failed or ran past the one-second scrape deadline. A failed reading omits the age series.                                                                                                                             |

The `mail` and `file_delete` workers count individual successes (`succeeded`) and scheduled retries (`retry`). Mail also counts final delivery failures (`failed`) and expirations (`expired`). `poll_failed` counts a failed run of either queue worker. `auth_cleanup` counts successful and failed maintenance runs.

Sum watch gauges and counter rates across replicas in a deployment. For confirmation latency percentiles, sum histogram bucket rates by `scope` and `le` before applying `histogram_quantile`. Each replica reads the same database queues, so take the maximum reported age per `worker` and check for failed readings separately. The endpoint exports fixed labels for board scope, failure reason, worker, and outcome. It contains no account identifiers, email addresses, task data, or exception messages.
