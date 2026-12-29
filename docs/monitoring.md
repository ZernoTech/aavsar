# Aavsar service checks and monitoring

## Check the local installation

1. Start Aavsar as usual. On a fresh checkout, run `./mvnw.cmd test-compile` in `backend` with Maven Central access once before using the offline launchers.
2. Double-click **Check Aavsar Health.cmd** in the project folder. Expect six green results. A service may need a few seconds for its first database check.
3. For ongoing checks from PowerShell, run `& ".\Check Aavsar Health.cmd" --watch` and press Ctrl+C to finish. For automation use `--no-pause`. Exit code 0 means every check passed and 1 means a check failed.

The checker reads the website shell on port 5173, the website's proxy to the owner API, then both probes directly on each backend. Durations measure local HTTP round trips. These checks do not sign in, query a tenant, send email, or verify that JavaScript renders successfully.

| Failure | Where to look first |
| --- | --- |
| Website only | Check the Vite terminal and port 5173. |
| Website to owner API only | Check the Vite proxy to 8082 and the legacy `/api/health` response. |
| Owner API live | Check port 8082 and `backend/target/owner-runtime.log`. |
| ZERNO Super Admin live | Check port 8083 and `backend/target/platform.log`. |
| Ready fails while live passes | Check PostgreSQL, pool waits, network connectivity and recent service logs. Retest after recovery. |
| HTTP 401, 403 or login redirect on probes | Confirm the updated build is running on the expected port and that probe routing is correct. |

## Configure the host

Run separate probes for the owner and platform services. Keep ZERNO on a private interface. Use GET with no credentials or cookies. Only status is returned. HTTP 200 means UP. Treat a timeout or any other status as a failed probe.

| Path | Use |
| --- | --- |
| `/actuator/health/liveness` | Process health. Independent of PostgreSQL. Allow enough startup time before restarting a service. |
| `/actuator/health/readiness` | Route traffic only when Spring accepts requests and the service's own database pool has passed a recent check. |
| `/api/health` | Compatibility check for Aavsar and the Vite proxy. Reports liveness only. |

Each service borrows one connection, calls JDBC validation with a two-second timeout, and releases it. The next sample starts five seconds after completion. Readiness fails before the first success, on validation failure, or after 15 seconds without a fresh success, even if pool acquisition is blocked. A brief outage between samples can be missed. These probes do not check individual business permissions, SMTP or backups.

Start staging with a five-second probe interval, a two-second HTTP timeout and three consecutive failures before removing a target. Use a separate startup grace period. Investigate a shared database outage before restarting healthy processes.

## Private metrics and alerts

Metrics access defaults to HTTP 403. To enable scraping, supply an independent `AAVSAR_METRICS_TOKEN` to each backend from the host's secret store. Generate 32 random bytes per service, encoded as unpadded base64url. Each configured value must contain 32–128 letters, digits, hyphens or underscores. Restart after changing it. Keep the token out of URLs, source files and browser code.

Use a private TLS connection, or loopback on the same host. Block the metrics path at the public proxy. Configure one Prometheus scrape job per service with `metrics_path: /actuator/prometheus`, `authorization.type: Bearer` and `authorization.credentials_file` pointing to the corresponding mounted token file. Set a 15-second scrape interval. Browser sessions grant no metrics access.

Check these example PromQL expressions against staging traffic. The thresholds are starting points for review.

| Signal | Expression | Suggested action |
| --- | --- | --- |
| Scrape failure | `up{job=~"aavsar-owner\|aavsar-platform"} == 0` | After one minute, check the target, network and token. |
| Database probe | `aavsar_database_ready{application="aavsar"} == 0` | After 30 seconds, check PostgreSQL and the affected pool. |
| Pool pressure | `min_over_time(hikaricp_connections_pending{application="aavsar"}[1m]) > 0` | Inspect slow statements and connection use before increasing pool size. |
| Server errors | `sum by(service) (increase(http_server_requests_seconds_count{application="aavsar",status=~"5..",uri!~"/actuator/.*"}[5m])) > 0` | Check the error area in the service logs. |
| Report latency | `histogram_quantile(0.95, sum by(le) (rate(http_server_requests_seconds_bucket{service="owner",uri="/api/bookings/reports"}[5m])))` | Investigate sustained values above two seconds with sufficient report traffic. |

The request logger records a fixed area, status and elapsed milliseconds for server errors and requests lasting at least two seconds. Keep platform and owner logs private, redact sensitive fields in the hosting pipeline, and configure rotation and retention. The local launchers replace their logs on restart.

Before hosting, connect the collector and alert destination, then rehearse an outage in an isolated staging environment. Confirm readiness returns 503 while liveness stays 200, traffic resumes after recovery, and an alert reaches the intended operator. Never interrupt a customer database to test alerts.
