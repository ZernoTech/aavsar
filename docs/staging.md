# Phase 5 staging and release checks

## Run the private rehearsal on Windows

1. Use the project PC with Windows PowerShell 5.1, JDK 21 (including `keytool`), PostgreSQL 16 tools, Node.js, npm and Microsoft Edge. Use the standard Program Files locations for PostgreSQL and Node. On a fresh checkout, run `npm.cmd ci` in `frontend` and `.\mvnw.cmd package -DskipTests` in `backend` first to install dependencies and populate the Maven cache.
2. Double-click **Check Aavsar Staging.cmd** in the project folder. Leave the window open until all six steps finish. Your regular services can stay running. The launcher generates credentials and uses a new PostgreSQL cluster on a temporary loopback port. It never needs your existing database password, Gmail password, recovery passphrase or OneDrive account.
3. Look for **Private staging rehearsal passed. Temporary services and data removed.** Press any key to close the window. For an unattended run, use `& ".\Check Aavsar Staging.cmd" --no-pause` in PowerShell. A nonzero exit code blocks promotion.

### What each step proves

| Step | Pass condition |
| --- | --- |
| 1. Website | TypeScript, the production build and all five compressed JavaScript budgets pass. |
| 2. Database | Flyway applies the versioned migrations to an empty cluster. The migration count matches the source tree. The backend packages successfully. |
| 3. Services | Separate owner and ZERNO processes run the same packaged JAR with distinct roles and passwords. Probes return 200. Each service accepts only its own metrics token. |
| 4. Browser and API | Headless Edge opens the built site over local HTTPS. Two owners register with preview codes and start separate trials. The checks cover cookies, CSRF, venue isolation, booking, reports and the private ZERNO subscription list. |
| 5. Recovery | The backup reader creates an encrypted archive. A second disposable cluster restores it and checks privileges, tenant boundaries, trial lengths, the reservation, quote and payment. |
| 6. Outage | Stopping the test database produces readiness 503 and liveness 200 on both services. Restarting that database restores readiness and private metrics without restarting either application. |

The synthetic Rose booking reserves a hall on April 12 and 13 of the following year. April 14 at midnight is available. The agreed amount is INR 90,000 against a standard INR 100,000. The INR 30,000 advance was received before the event dates, leaving INR 60,000 due and zero collected during the event dates. Lotus must see no Rose bookings, receipts or totals.

The rehearsal rebuilds `frontend/dist`. It uses a temporary Vite preview server, a self-signed certificate accepted only by the test browser contexts, and loopback HTTP to the backends. The archive, test mail, keys and logs are temporary. OneDrive sync, external monitoring pings and SMTP delivery are outside this run. No permanent website or system certificate is installed.

If a check fails, record the failed step and the first error. Resolve it and rerun from step 1. Close other build jobs if files are locked. If Windows interrupts cleanup, inspect the specific `backend/target/stage-…` directory and its process logs. Confirm that its PostgreSQL cluster is stopped before removing any temporary files. Never stop the normal PostgreSQL service for this drill.

## Run the separate performance suites

The normal backend run skips the [report fixtures](owner-onboarding.md#phase-5-calendar-and-report-performance) and [concurrent owners](owner-onboarding.md#phase-5-concurrent-owner-checks). Run each command separately from the project root when the PC is available for load testing.

```powershell
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File .\backend\scripts\test-local.ps1 -PerformanceOnly
& ".\Check Aavsar Load.cmd" --extended --no-pause
```

Record the sample sizes, p95 response times, pool waits and booking race results. Compare runs on the same hardware. These separate fixture suites exercise backend code directly and do not measure the performance of a hosted release.

### Local rehearsal results

This run used the default six owner connections and continuous requests without pauses. The table shows the time within which 95% of each type of read completed. The race ran separately from the timed reads.

| Owners | Timed reads | Monthly report p95 | Availability p95 | Pool samples with waiting requests | Conflicting confirmations rejected |
| --- | ---: | ---: | ---: | ---: | ---: |
| 25 | 1,250 | 881 ms | 673 ms | 268 of 280 | 23 |
| 50 | 2,500 | 1,553 ms | 1,463 ms | 512 of 524 | 48 |

Each race produced one successful booking per business. The sessions verified second-day conflicts, release at midnight and tenant isolation. At 50 owners, up to 45 requests waited for a connection. Recheck database capacity, query timings and connection waits on the intended host before changing the pool size or promising a concurrency level.

## Before a hosted pilot

Keep staging private and use synthetic accounts. Record the commit, artifact identifiers and test results for each release.

- [ ] Run **Check Aavsar.cmd**, the production browser suite (`npm.cmd run test:production` in `frontend`) and the private rehearsal on the release candidate. Fix failures before promotion.
- [ ] Choose the host, region, spending limit and staging hostname. Put staging in a separate network and database with separate secrets. Restrict the ZERNO console and metrics to operator access. Keep database ports private.
- [ ] Deploy the built static site behind a trusted HTTPS endpoint. Proxy only the owner API at `/api/`. Test certificate trust, renewals, secure cookies for both services and correct client addresses for rate limits. Restrict forwarded headers to the trusted proxy. Keep Vite preview on the test PC.
- [ ] Rehearse upgrading a populated copy of the previous **synthetic** release. Take a pre-upgrade backup, migrate once with the migration account, validate schema and grants, and start the `runtime` and `platform` profiles separately. Confirm the prior release can be restored in isolation and measure recovery time. Agree on acceptable downtime and data loss before cutover.
- [ ] Use a restricted mail testing inbox with a recipient allowlist. Follow [owner onboarding](owner-onboarding.md) for mail configuration. Check OTP, password reset, staff permissions and the full [two-day event workflow](product-vision.md) through the hosted proxy.
- [ ] Connect [private monitoring and alerts](monitoring.md) and provision [independent backups](backup-recovery.md) for the hosted database. Test restore from off-site storage, missed-run detection and actual alert delivery. The Windows backup task protects its configured local database only.
- [ ] Repeat concurrent-user and report checks on the chosen hardware. Review pool waits, latency, error rates and logs. Rehearse removing traffic and rolling back before admitting real venues.
