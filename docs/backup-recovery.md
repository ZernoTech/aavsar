# Windows backup and recovery

## Set up on the local Aavsar computer

Use the Windows account that runs Aavsar. Keep the repository in a trusted, stable folder. The task executes scripts from this checkout. The tools require PostgreSQL 16 and Node.js 24 in their standard Program Files locations and Windows PowerShell 5.1. Allow room for the database, indexes, temporary dumps and retained archives. Enable disk encryption because temporary recovery data is plaintext.

1. Double-click **Configure Aavsar Backup.cmd**. Save a new unique recovery passphrase of 20 or more characters in a separate password manager. Type it twice in the hidden prompts.
2. Enter the existing local PostgreSQL administrator password for `postgres` when prompted. Setup uses it once to create `aavsar_backup`. Keep it private. A retry can reuse the saved passphrase and any previously provisioned login.
3. Wait for the restore checks, verified archive path and **Backup setup complete**. Only a successful backup triggers task registration. If Task Scheduler denies registration, the verified file remains. Check task permissions and retry setup under the same account.
4. Open **Aavsar Backup.cmd**, choose **1** and check the latest file and next scheduled time. **2** makes an extra verified backup. **3** tests the latest file with the passphrase you saved independently. Test this before relying on automation.
5. Copy only verified `.avb` files to separate protected off-machine storage. Keep the recovery passphrase independently accessible. Rehearse recovery from that copy on another isolated machine. Never upload archives, credentials, recovery directories or code screenshots containing secrets to GitHub.

Option **5** tests the newest local archive with the passphrase protected by the original Windows account. It performs an isolated restore without displaying the passphrase. Only option **3** checks whether your separately saved passphrase works. Press **3** once without Enter. Wait for the hidden prompt, type the passphrase and then press Enter. One blank entry prompts again. A second blank cancels the check. If you lose the independent copy, preserve the existing Windows profile, settings and archives until you have established and tested independent recovery.

The task **Aavsar - verified daily backup** runs at 8 PM local time as the current signed-in user. It requests catch-up when available and two retries 15 minutes apart on failure. A powered-off computer or signed-out user can miss runs. Check option **1** after the first scheduled run. Task result 0 means success and 267011 means it has not run yet. A missing or disabled task, a failed last run or no archive in 26 hours needs investigation. Run option **2** to diagnose a failure interactively. Do not depend on this schedule for unattended hosting.

## Change the passphrase and verify your independent copy

1. Use the original Windows account. If you have lost your independent copy, check option **5** first. Leave the existing Windows profile, archives and settings in place.
2. Create a unique single-line passphrase of at least 20 characters. Save it in a password manager you can access from another device. Give the entry a date so you can match it to the archives it protects. The timestamp in an archive filename only identifies when it was created.
3. Open **Aavsar Backup.cmd** and press **6** once without Enter. Type the new passphrase at the hidden prompt, press Enter and repeat. You can cancel before confirmation with Ctrl+C. This requires the working Windows settings and local database. It does not ask for the previous passphrase.
4. Wait for **Passphrase changed** and the verified archive path. The tool creates a fresh snapshot and tests an isolated restore before changing the setting used by future backups. It skips retention on this run. Future regular backups still apply normal local retention.
5. Reopen the menu, press **3**, then enter the new passphrase from your independent copy. Wait for **Your separate passphrase works**. If the test fails, check your saved entry and try again. Preserve your Windows profile and archives.

Older backups keep their original passphrases. Keep previous password manager entries for as long as you need those files. On the original Windows profile, **9** lets you select a local archive by its original filename and recover it with the saved Windows setting into a separate stopped cluster. Protect this plaintext cluster as described below. Preserve the Windows-protected setting history. Losing this profile without an independent copy of the original passphrase can make those older files unusable on another PC.

## Optional copies to personal OneDrive

1. Check that the personal OneDrive account on this PC is approved for data from every business. Use a private, unshared destination. Keep all recovery passphrases outside this folder.
2. After **3** succeeds, reopen the menu and press **7**. Check the displayed destination and type **ENABLE** followed by Enter. Press Enter alone to cancel. If a new backup appeared since verification, repeat **3** for the latest file.
3. The tool copies only the latest verified encrypted archive to OneDrive under **ZERNO Technologies → Aavsar → Database Backups**. It compares the local copy with the verified file. Future regular backups also copy there. Earlier files, Windows settings, lock files and recovery workspaces stay local.
4. Sign in to OneDrive on the web and confirm the exact filename appears. A local file check cannot confirm the cloud upload. Download a copy and rehearse recovery on an isolated host. Review the folder after the next scheduled backup too.
5. Check **1** for configuration status. A change to the linked account, folder or recovery setting pauses copies. Check the destination before repeating **3** and **7**. If copying fails after a local backup succeeds, the verified local archive remains available. Run **2** to retry with a fresh backup after correcting the problem.
6. Press **8** to stop future copies and automatic OneDrive cleanup. Existing cloud files stay in place. OneDrive sync can propagate deletions, so keep a separate offline or immutable copy for disaster recovery.

## Automatic OneDrive retention

Automatic cleanup starts **off**. It follows the local policy of keeping 30 days and at least the newest seven verified archives. The local and OneDrive folders are managed separately. Deletions in the sync folder propagate to OneDrive online and other synced devices.

1. Confirm a recent backup appears on OneDrive online and that you can restore a downloaded copy. Use **Aavsar Backup.cmd** under the same Windows account as the task.
2. Press **P**. Review the exact folder, matching files and any entries marked **Would remove**. This preview never deletes a file. Checking hashes can download online-only files.
3. Reopen the menu and press **R**. Review the preview again. Type **RETAIN** and press Enter to enable future cleanup. Enter alone cancels. Setup does not delete existing copies.
4. Press **1** to check configuration. Run **2** for a new backup or wait for the normal daily run. After the restore checks, OneDrive sync and any enabled Healthchecks.io signal succeed, the task applies retention. Review the summary and use **P** to inspect the remaining copies.
5. Press **X** to stop cleanup while keeping replication on. Reconnecting OneDrive with **7** also resets cleanup. Review **P** and enable it again with **R** if desired.

Enrollment records the hashes of synced copies that match local archives. Later runs add newly verified copies to a Windows-protected inventory tied to that OneDrive configuration. Each candidate must have a valid original UTC filename and modification time both older than 30 days. Only synced, hash-matching archives count toward the minimum of seven. Untracked, modified, linked and unsynced files are excluded. A file with no matching local original at enrollment stays unmanaged. Disabling cleanup discards this local inventory.

If a cleanup fails, check the folder and run **P** before retrying. A backup may have checked in successfully even if the subsequent cleanup failed. Review task failures and ZERNO retention alerts separately.

## ZERNO failure alerts

The existing daily task and menu option **2** use the same monitored backup operation. Updating the scripts in place requires no task reinstall or web server restart.

1. Open **Aavsar Backup.cmd** as the Windows user who configured the task. Press **1** to check the mail profile, pending alerts, OneDrive setting and task result. If email is unavailable, use **Configure Aavsar.cmd** to configure the shared Gmail sender. Preview mode cannot deliver alerts.
2. Press **A** from a fresh menu to send a single test notice to the saved Gmail sender. Look for **[ZERNO Aavsar] TEST - Backup email alerts** in that mailbox. Check spam too. The test performs no database or OneDrive operations.
3. For a routine end-to-end check, choose **2**. Expect an isolated restore, a verified local archive, and, when replication is enabled, Windows sync confirmation. Check the matching filename in OneDrive online. A successful run sends no new failure notice.

| Email subject after [ZERNO Aavsar] | Response |
| --- | --- |
| Database backup job failed | Check PostgreSQL, the backup login, tools, available disk space and restore checks. Keep the last known good copy. Run **2** after correcting the problem. |
| OneDrive replication failed or sync unconfirmed | The local archive passed its restore checks. Check the linked account, quota, network, sync client and file online. Repeat **3** and **7** if the account, folder or passphrase changed. |
| Backup completed but monitoring signal failed | The backup passed its checks, but the external monitor did not confirm receipt. Check the connection and the online check. Run **2** after correcting the issue. |
| OneDrive backup cleanup needs attention | The verified backup succeeded. Check the OneDrive account, available storage and permissions. Press **P** to inspect the retention plan. |

Each backup checks the encrypted copy and waits up to five minutes for the [Windows Cloud Files in-sync flag](https://learn.microsoft.com/en-us/windows/win32/api/cfapi/ne-cfapi-cf_placeholder_state). A slow upload or unsupported status provider can trigger an unconfirmed-sync warning. Check the web copy separately and rehearse a download and restore. Disabling replication with **8** skips the OneDrive check.

The job sends only a fixed description, UTC time and troubleshooting steps to the saved sender. It excludes raw errors, file paths, attachments, credentials and tenant data. An empty local marker per failure type records unsent notices for retry on the next backup, including a successful run. The original job failure still reaches Task Scheduler. Scheduled retries can generate another notice if the problem persists.

The job cannot send a local alert if it never runs, such as when the PC stays off or the user stays signed out. Verification, recovery and passphrase prompts do not generate failure emails.

## Independent monitoring for missed backups

An optional [Healthchecks.io check](https://healthchecks.io/docs/) sends its own email when a successful backup signal is overdue. It runs outside the backup PC and requires no inbound access. Existing Gmail failure alerts continue independently.

1. In a ZERNO-controlled Healthchecks.io project, create a check named **Aavsar daily backup**. Use one check per installation. Enable the [email integration](https://healthchecks.io/docs/configuring_notifications/) for that check and verify the operator mailbox. Use **Only POST** if available so opening a link does not mark a backup successful.
2. Under [Cron scheduling](https://healthchecks.io/docs/configuring_checks/), enter `0 20 * * *`. Choose the time zone of the Windows task, **Asia/Kolkata** for India, and set grace to **1 hour**. After activation, a missing 8 PM signal triggers an alert around 9 PM. Update both schedules if the task time or Windows time zone changes.
3. Copy the **UUID ping URL** beginning with `https://hc-ping.com/`. Treat it as a secret. Anyone holding it could report a false success. Keep it out of Git, screenshots, email and chat. Use a replacement check if the URL is exposed.
4. In **Aavsar Backup.cmd**, press **B**. Paste the URL at the hidden prompt and press Enter. Type **ENABLE** and press Enter. This stores the URL under the current Windows account using DPAPI and runs a real backup with your existing OneDrive settings. Clear the clipboard after pasting.
5. Wait for **Healthchecks.io accepted the verified backup signal**. Confirm **Up** online and check **1** locally for the acceptance time. A new check requires its first signal. A saved connection alone does not confirm activation or email delivery.

The daily task and option **2** send an empty [HTTPS POST](https://healthchecks.io/docs/http_api/) after a fresh backup passes its isolated restore and any enabled OneDrive sync checks. The provider sees the check identifier, source IP and time. The request contains no archive, tenant information, credentials for other services or error text. A manual verified backup can satisfy the same monitoring window. Older archives, recovery tests and email tests never check in.

Three unsuccessful delivery attempts fail the task and raise a distinct local monitor alert. A retry runs a fresh backup. No stale success is replayed. An overdue signal can indicate a missed job, failed verification, sync trouble or an unreachable monitor. Check the most recent archive and task result before taking recovery action.

### Rehearse a missed signal

Test outside the normal backup window. After the check shows **Up**, temporarily set its online schedule to **Simple** with a **2 minute** period and **1 minute** grace. Leave Windows backups enabled. Wait without running a backup until Healthchecks.io shows **Down** and the operator receives its email. Restore the daily cron expression, time zone and one-hour grace immediately, even if email fails. Run **2**, confirm **Up**, and recheck the next expected time. If no email arrives, verify the check's email integration and spam folder before relying on it.

To retire monitoring, pause the online check first. Press **D** in the menu and type **DISABLE** to remove the local setting. This leaves the backup task, OneDrive and local Gmail alerts intact.

## What is covered

The local source is `127.0.0.1:5432/aavsar_db`. A PostgreSQL custom-format logical dump includes all businesses together, schema, data, Flyway history and grants. Global role passwords, server settings, Windows credentials, Gmail settings, external files and application binaries are separate. Keep the matching application revision and configuration available for recovery.

This is a dedicated-cluster setup. The backup login needs BYPASSRLS to read every tenant. It has SELECT grants on public tables and sequences, including future objects created there by postgres, and defaults to read-only transactions. Restrict this account to the Aavsar database and loopback in server access rules. Review grants for any future schemas or additional object owners. Never use this role for either web service. DPAPI protects the generated backup password and recovery passphrase for the local Windows user. Anyone running as that user can use those settings.

Archives live in `%LOCALAPPDATA%\ZERNO\Aavsar\Backups`. The format uses Node's scrypt and AES-256-GCM with a random salt and nonce per file. Before publishing an archive, the script authenticates it, restores it into a new loopback cluster, checks schema, permissions, tenant isolation without an identity and the booking overlap constraint, then stops the cluster. This checks restorability without reconciling every live business balance. Only after success does retention remove matching archives older than 30 days, keeping at least the seven newest. Concurrent operations use a shared lock.

An interrupted run can leave a private `work-*` folder. Review it promptly. If a temporary database is running, identify its exact data path and port before stopping it. Never delete a running cluster. Avoid copying the entire backup directory because recovery workspaces contain unencrypted data.

## Recover without overwriting the live database

1. During an incident, isolate affected services and preserve the current database and logs. Record the last known good backup timestamp and potential missing transactions. Restore only trusted archives. A PostgreSQL dump may execute SQL as the recovery administrator.
2. On a separate trusted Windows host, install the matching tools and checkout. Copy the chosen archive there. Setup and original DPAPI files are unnecessary for recovery.
3. Open **Aavsar Backup.cmd**, choose **4**, enter the full archive path, the original recovery passphrase and a **new** recovery administrator password. The tool leaves a new stopped PostgreSQL cluster in a private `recovered-*` folder. Keep this plaintext folder protected. No existing data directory or service is replaced.
4. On the recovery host, use the printed folder and a free port. The following example uses 55432. Keep the service bound to loopback.

```powershell
$data = Read-Host 'Exact recovered folder path'
$bin = "$env:ProgramFiles\PostgreSQL\16\bin"
& "$bin\pg_ctl.exe" -D $data -o "-h 127.0.0.1 -p 55432" -l "$data\review.log" -w start
& "$bin\psql.exe" -X -W -h 127.0.0.1 -p 55432 -U postgres -d aavsar_db
```

5. Verify the restored migration version and expected data. The application roles are created with NOLOGIN. For a controlled staging test, set fresh credentials using psql's `\password aavsar_runtime` and `\password aavsar_platform`, then enable LOGIN on those roles only. Keep the backup role disabled until separately re-provisioned. End psql with `\q`.
6. Point isolated application instances at the recovered host and port, with outbound mail disabled. The normal local launchers are pinned to port 5432. Confirm two businesses remain separate, test multi-day availability and reconcile receipts, balances, expenses and subscriptions against trusted records. Check for stale credentials, pending activation codes and changes since the snapshot.
7. Record restore duration and missing transactions. Stop the staging cluster when finished.

```powershell
& "$bin\pg_ctl.exe" -D $data -m fast -w stop
```

Production cutover is a separate operator decision. Plan a write freeze, reconcile newer records, preserve a rollback copy, rotate credentials, re-establish backups and test both services before reopening access. Before accepting hosted customers, configure off-site backups, recovery objectives, alerting and a staging rehearsal. Use PostgreSQL continuous archiving or a managed equivalent if point-in-time recovery is required.

## Developer regression drill

Run `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File .\backend\scripts\backup\test-retention.ps1` to test enrollment, preview, guards, retirement of expired files and opt-out with a disposable directory.

Use `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File .\backend\scripts\backup\test-alerts.ps1` for simulated failures, retry and redaction checks. It uses a temporary directory and a fake mail transport. No live services are interrupted.

Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\backend\scripts\test-local.ps1 -BackupOnly` from the repository root. It uses disposable clusters, two businesses and 12,000 sample bookings. It checks distinct payment totals, restricted staff and nonmember access, recovery, rotation, rollback, historical key selection, verification, tampering, a wrong passphrase and retention. A temporary directory simulates OneDrive for initial and subsequent copies. The two intentionally rejected archives produce expected error messages. Check the final success message and exit code.
