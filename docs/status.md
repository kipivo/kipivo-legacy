# Public service status

The status app runs on Cloudflare Workers independently of the Kipivo gateway, API, PostgreSQL and Redis. A Worker cron trigger fetches UptimeRobot data every five minutes and stores one complete snapshot in Workers KV. The browser reads `GET /api/status` on the status domain.

## Choose a monitoring source

The default `UPTIMEROBOT_STATUS_PAGE_ID=h2WEcrMApk` in `apps/status/wrangler.jsonc` uses the [public Kipivo status page](https://stats.uptimerobot.com/h2WEcrMApk). It currently lists one monitor, `kipivo.com`. The Worker uses the data feed that powers the public page and needs no API key. That feed is separate from UptimeRobot's documented v3 API. Public snapshots include monitor names, links to monitor details, current states, daily history, and 30- and 90-day uptime when available.

To monitor a self-hosted instance via a public UptimeRobot page, set `UPTIMEROBOT_STATUS_PAGE_ID` to the identifier from its URL. The collector follows up to 20 pages of monitor results and publishes them together after verifying the count. Review which monitor names and details the public page exposes.

To use authenticated current states on the same dashboard, set only `UPTIMEROBOT_API_KEY` to a read-only key from the account that owns the public monitors. The Worker reads the v3 monitor list in pages of 200, up to 20 pages, stopping as soon as it finds all published IDs. Only monitors selected on the public page appear on the dashboard. Their names, detail links, daily history and period uptime come from that page. If a published ID is missing from the account or either source fails, the Worker retains the previous snapshot and marks it stale. [UptimeRobot v3 API](https://uptimerobot.com/api/v3/)

For a private v3 setup, create the three monitors below and configure alert recipients in UptimeRobot. Set the read-only key and all three numeric IDs. Any nonblank monitor ID selects this mode. It publishes only the three service states.

| Binding                     | Monitor                  | Expected result                                            |
| --------------------------- | ------------------------ | ---------------------------------------------------------- |
| `STATUS_WEBSITE_MONITOR_ID` | Homepage at `/`          | The HTML contains text specific to the homepage.           |
| `STATUS_API_MONITOR_ID`     | API at `/readyz`         | The gateway returns HTTP 200 for a ready API and database. |
| `STATUS_DOCS_MONITOR_ID`    | Documentation at `/docs` | The final page contains text specific to the docs.         |

## Run locally

Run `mise exec -- bun run --cwd apps/status demo` from the repository root to preview without credentials. Open <http://localhost:8788> and select **Operational**, **API outage**, or **Delayed update**. Each scenario has its own URL. The three demo services and their uptime history are simulated.

Select a service to open its detail page at `/monitors/<id>`. Direct navigation, reloads and the browser Back button all work. In the demo you can switch scenarios while keeping the same service selected, for example at <http://localhost:8788/outage/monitors/api>. Previously shared `#monitor=<id>` links still work.

Use the header on either page to choose English or Simplified Chinese and a light, dark, or system theme. On your first visit, the site follows your browser’s preferred supported language and your system appearance. It remembers manual choices for subsequent visits in the same browser on the same origin.

## Service details

The overview and detail views use the same cached snapshot. For public monitors the detail view includes the check interval, period uptime, daily history, response times, and recent monitoring events when UptimeRobot publishes them. Use the chart or arrow keys to inspect a specific measurement. Private monitors configured through the three fixed monitor IDs show their known states.

The detail page starts with 90 days of daily uptime, followed by the 24-hour, 7-day, 30-day and 90-day availability figures. The response-time report covers the last two days. When regional reports are available, the region selector switches between all regions and a probe region enabled on the public page. Recent events appear below the chart.

With a read-only key the collector requests response-time measurements and 30-day incident totals for monitors with the corresponding public reports enabled. The public feed supplies available latency reports when v3 samples are unavailable.

The five-minute job refreshes current states before collecting optional detail reports. It rotates through up to four monitors per run, carrying forward recently collected details for up to 15 minutes. A missing metric has no effect on the monitor’s current availability.

## Verify live collection

To validate live collection, install the pinned dependencies and start Wrangler with scheduled events enabled.

```sh
mise exec -- bun install --frozen-lockfile
cd apps/status
mise exec -- bun run dev --test-scheduled
```

Open <http://localhost:8787>. To use the default public source, leave the private bindings unset. For authenticated states, copy `.dev.vars.example` to `.dev.vars`, set the key and restart Wrangler. Fill in the three monitor IDs only for the private setup. Trigger a collection and inspect the status response.

```sh
curl 'http://localhost:8787/cdn-cgi/local/scheduled?format=json'
curl http://localhost:8787/api/status
```

## Deploy

From `apps/status`, log in to Cloudflare and deploy the default public configuration. Wrangler publishes the static site, installs the five-minute cron trigger and binds a dedicated `SNAPSHOTS` KV namespace.

```sh
mise exec -- bun x wrangler login
mise exec -- bun run deploy
```

To enable v3 states on a deployed public page, set the Worker secret with `mise exec -- bun x wrangler secret put UPTIMEROBOT_API_KEY`. For a private v3 deployment, supply the key and all three IDs from the ignored `.dev.vars` file with `mise exec -- bun run deploy --secrets-file .dev.vars`. When switching from the private setup to the public page, remove the three monitor ID bindings.

Check `/api/status` after the first scheduled collection. Verify that `updatedAt` is recent and that the service list and states match the selected UptimeRobot source. To publish on your own domain, add the following top-level field to `apps/status/wrangler.jsonc`, substituting a hostname in your Cloudflare DNS zone, then deploy again.

```json
"routes": [{ "pattern": "status.kipivo.com", "custom_domain": true }]
```

Set the **build-time** variable `VITE_STATUS_URL=https://status.kipivo.com` on both the Web and Docs services once the status site is serving. Rebuild both to publish the links in the homepage footer and Docs sidebar. With Docker, pass `--build-arg VITE_STATUS_URL=https://status.kipivo.com` when building each image. Self-hosters can set their own URL or leave the variable unset to hide the links.

## During an incident

The timestamp is the last successful collection. A failed collection preserves the preceding snapshot for that source and marks it as historical. Each public page caches authenticated and unauthenticated snapshots separately. The private setup uses a separate key. If scheduled collections stop, the historical warning appears once the data is 15 minutes old.

Until the first successful collection, the page shows that live data is unavailable. A failed first collection or an unavailable snapshot store returns HTTP 503 from the JSON endpoint. The static page can still load.

If updates stop, inspect the Worker's scheduled invocation logs. For the public source, check that the public page loads and its data feed responds. For private v3, check the read-only key and all three monitor IDs. Confirm that the page recovers on the next successful collection. [Cloudflare scheduled events](https://developers.cloudflare.com/workers/runtime-apis/handlers/scheduled/)
