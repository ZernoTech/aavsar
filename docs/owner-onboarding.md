# Owner onboarding for local development

## Windows startup

Run Configure Aavsar.cmd once. Enter the existing runtime and platform database passwords, then choose Gmail or preview. The launchers validate database logins and save each separately. Both services share the email setting. Start Aavsar.cmd starts the owner website and both services, skipping ports already in use. Start ZERNO.cmd starts only Super Admin. Allow the servers time to start.

Windows DPAPI protects the files aavsar_runtime.dpapi, aavsar_platform.dpapi and owner-mail.dpapi in %LOCALAPPDATA%\ZERNO\Aavsar. Processes running as this Windows user can access them. Run Configure Aavsar.cmd again after changing the Gmail app password and restart the services. To forget saved startup settings, remove only those three files. The separate platform-login.dpapi file stores the Super Admin browser password.

## Website sign-up

Apply V32, then restart the owner service with backend/scripts/start-runtime.ps1. Enter the aavsar_runtime database password and choose Gmail (G) or local preview (P). Each service has its own mail configuration. For deployment, supply the SMTP settings to both services independently.

On port 5173 choose Register, enter a business and unused email, then choose Send verification code. Keep that window open. Use the newest six-digit code within five minutes, choose a password and start the trial. The owner app signs in automatically. The separate invitation path uses Activate with code.

Each code allows five attempts. Resending after 60 seconds replaces it. Requests are limited to five per mailbox and 30 per client address in an hour. Gmail dot and plus variants share eligibility. An existing account or outstanding invitation can prevent a new code. Before deployment, configure trusted proxy handling for client addresses. The trial begins only after successful verification.

## Owner sign-in by email

Apply V34 and restart the owner runtime. Choose **Sign in with email OTP** and enter an existing owner address. Keep the same browser session open. Enter the latest six-digit sign-in code within five minutes and choose **Verify and sign in**. Password login remains available. Staff and platform operators use their existing credentials.

The sign-in code works once and allows five attempts. Resend after 60 seconds. Limits are five sends per owner and 30 requests per client address per hour. Resetting the password invalidates earlier sign-in codes. The runtime uses its own SMTP settings or local preview for .test accounts.

## Owner password recovery

Apply V33 and restart the runtime service. Use **Sign in → Forgot password?** with the exact registered owner address. Use Gmail mode for live accounts and preview mode for local .test accounts. Keep the request window open and enter the newest six-digit code there within five minutes. Enter and confirm a password of 8–16 characters with an uppercase letter, a number and a special character. The trial and subscription dates stay the same.

Recovery has its own codes, separate from registration and invitations. Allow five tries per code, one send per minute, five sends per owner per hour and 30 requests per client address per hour. The same response covers unknown owners and throttled requests. Check the runtime logs for mail failures. Delivery runs in memory so a restart can interrupt pending messages. After a successful reset, older owner sessions lose access on the next protected request. A confirmation email is queued separately.

## Owner invitations from ZERNO

Run backend/scripts/migrate-local.ps1 once for V31 with the existing database administrator login. Restart the platform service with Start ZERNO.cmd. The owner app and platform use the same database.

1. Sign into http://127.0.0.1:8083/platform.html and expand **Owner invitations**.
2. For a new invitation enter a verified business name and owner address. Older pending registrations remain under **Awaiting activation**. New website sign-ups use email verification directly.
3. The Windows launcher defaults to local preview. Use a unique address such as owner@demo.test and **Create preview**. Open %LOCALAPPDATA%\ZERNO\Aavsar\MailPreview in File Explorer. The newest text file contains a private code for the local test account. Delete the file after testing. Preview creates a usable local invitation and never contacts a mail server.
4. In a separate browser session open the owner app, choose **Activate with code**, paste the newest code and set a password of 8–16 characters with an uppercase letter, a number and a special character. Start the trial and sign in. Refresh the platform to verify the request disappears and the trial appears. A resend after 60 seconds replaces the code. Codes expire after 24 hours.

### Live mail

Configure only the platform process through a secret store or private environment. Set ZERNO_MAIL_MODE=smtp, ZERNO_MAIL_HOST, ZERNO_MAIL_PORT (default 587, authenticated STARTTLS required), ZERNO_MAIL_USER, ZERNO_MAIL_PASSWORD, ZERNO_MAIL_FROM (verified sender address) and ZERNO_MAIL_OWNER_URL (the customer's HTTPS sign-in URL). Restart the platform. Without a mode the Java service disables mail. Never use preview on a hosted deployment.

Use **Send invitation** or **Approve and email** only with a verified recipient. SMTP acceptance cannot guarantee inbox delivery. A send error rolls back the request change. After a timeout or database commit failure, refresh and check pending status before resending. An email accepted before a failed commit may contain an invalid code. No background retries or bounce tracking are configured.

## Manual fallback

1. In a PowerShell terminal at the project root, run .\backend\scripts\start-runtime.ps1 and enter the existing aavsar_runtime password. Skip this if port 8082 is already running with V25.
2. Open http://127.0.0.1:8082/owner.html and use Register. Use the same host for the entire session.
3. In a second PowerShell terminal at the project root, the administrator runs .\backend\scripts\issue-code.ps1 and enters the postgres password. Verify the email independently before sharing a code. Enter the owner email and leave the business name blank to approve the pending signup. Check that the returned business is correct. UPDATE 0 means no code was issued.
4. For administrator invitations, skip registration and enter both the verified email and business name in the same script. Supplying a business name replaces any pending request for that address. Never give database credentials to a business owner.
5. Share only the one-time code privately with the verified owner. It expires in 24 hours. Issuing another code replaces the previous one.
6. On Activate, enter the code and choose a new owner password of 8–16 characters with an uppercase letter, a number and a special character. Use a unique password. Sign in using the owner email and password to see the trial end time. Sign out when done.

## Design

Both paths activate one new business and its first OWNER atomically. The 30-day trial begins on activation and lasts 720 hours. An existing account cannot claim another business through this flow. Expiry is reported on the account screen. Expired subscriptions restrict business operations. Owners can request renewal. For manual approvals see [the local ZERNO dashboard](../AAVSAR.md#zerno-super-admin-dashboard). Billing remains separate.

Flyway V3 expects a privileged migration account able to provision rows under forced row security. Run the web server only with the runtime profile. The local database login can invoke narrowly scoped functions for requests, activation and login. Protect that credential as the login function returns password hashes to the application. The app obtains the user and tenant identifiers from the authenticated session and checks active membership on each profile read.

## Sessions and account history

Apply V35 before starting this version of the owner runtime. Run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File backend\scripts\migrate-local.ps1` from the repository root and keep the migration password private. Restart the owner service after the migration succeeds.

Owners can open **Account → Signed-in devices** even when business operations are paused. Each row represents a browser session, so another browser or an Incognito window can appear as a second device on the same computer. Browser labels are estimates. Compare sign-in and last active times in IST to distinguish similar sessions. Refresh devices to see changes, or sign out a single session or all other sessions. The current browser stays signed in. Revocation blocks subsequent protected requests. It cannot erase previously displayed records on an offline device.

Owner and staff sessions expire after 30 minutes without activity or 12 hours after signing in. The React workspace checks access once a minute while visible and on focus. Background checks alone do not renew activity. ZERNO Super Admin retains its separate 15-minute session timeout. Staff activity and owner-initiated staff sign-out remain under **Users & security**.

**Sign-in history** shows the latest 50 events for the signed-in owner in this business. V35 records successful password and email OTP logins, rejected password submissions for existing owners, rejected sign-in codes with a matching browser challenge, password resets, explicit sign-outs, remote sign-outs and detected timeouts. It does not store passwords, codes, session cookies or raw browser headers. The 50-row display limit does not delete older records. Set an appropriate retention policy before production.

History persists in PostgreSQL. Live sessions use the current application process. Restarting the service ends sessions and does not create a sign-out event for each browser. Use a shared session registry before deploying multiple runtime instances.

## Sign-in and code limits

The owner service checks password attempts for owners and staff. The platform service checks ZERNO logins separately. Within a 15-minute window the first five password attempts for a normalized sign-in ID can proceed. The next attempt is blocked until the window ends. Successful authentication clears that ID's failure count. Each client IP also has a budget of 30 failed attempts per 15 minutes. In-flight requests reserve capacity. Blocked requests do not restart the timer. Owners can still use email sign-in during a password cooldown.

The owner service also applies the following combined request limits across registration, email login and password recovery. Each fixed window starts with its first request. Repeated submissions count even if delivery is suppressed.

| Operation | Per email address | Per client IP |
| --- | --- | --- |
| Code requests | 8 per hour | 30 per hour |
| Code verification | 15 per minute | 60 per minute |

These limits apply to unknown addresses too. HTTP 429 includes Retry-After in seconds. PostgreSQL separately enforces the existing per-purpose send quotas, resend cooldown, five verification attempts per code and expiry. A generic send response does not guarantee delivery.

The additional request counters are local to each process and reset on restart. Use a shared rate limiter before scaling to multiple instances. Configure trusted proxy forwarding before deployment and check that unrelated users are not all counted under a single proxy IP. The local Vite proxy can group multiple browsers under loopback.

## Verification

On Windows, double-click **Check Aavsar.cmd** in the project root. For an unattended run use `& '.\Check Aavsar.cmd' --no-pause` from PowerShell. The command exits with a nonzero status if a step fails. Use Java 21, PostgreSQL 16 installed under Program Files, Node 24, Microsoft Edge and the Maven wrapper. Run `npm ci` in frontend after a fresh checkout. Keep port 5174 available.

1. The frontend build checks TypeScript and bundles the site.
2. Playwright starts a separate local test site without the development API proxy. It uses mocked HTTP responses for browser workflows.
3. The backend runner starts a temporary PostgreSQL cluster on loopback with generated credentials. It applies all versioned SQL files in order, creates the restricted roles, seeds two businesses and runs the platform and runtime suites separately. Codes come from local preview files. It shuts down the test cluster and removes its directory on normal completion or test failure. Never enable these fixtures against a shared database.

For backend checks alone, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File backend\scripts\test-local.ps1` from the project root. The separate process keeps test environment variables local. These checks exercise a fresh schema. Rehearse Flyway upgrades from an existing database separately.

Before public launch verify live email delivery, rate limiting, account recovery, admin authentication, HTTPS and subscription enforcement. Keep this development instance on loopback.

## Local migration to V30

From the project root run .\backend\scripts\migrate-local.ps1 in a separate PowerShell window. It runs Flyway via the Spring context test with local postgres credentials. Check backend/target/local-migration.log before restarting the runtime. V26 adds a separate platform service. V27 grants the existing service accounts access to the plan functions. Restart both services after migrating. Use -SetupPlatform only when provisioning the platform role for the first time. The venue runtime has no platform grants. For new installations create the runtime role after applying the migrations.

## Multi-business release check

Run the service under the runtime profile with the restricted login. Startup requires active and forced row security and denies TRUNCATE access for tenants, app_users and business tables with a tenant_id column. The runtime role must use functions to access owner_requests, owner_credentials, staff_access, website_codes, website_send_limits, owner_resets and owner_login_codes. Startup fails if any of these seven tables are missing or the role has direct table or column permissions. Apply migrations through at least V34 and check the named tables and grants if startup fails. Keep migration credentials out of the running service.

Run Check Aavsar.cmd to verify the startup checks on the disposable database. RuntimeDatabaseCheckTests simulates a missing table, unexpected privileges and missing forced row security. Each change rolls back. OwnerFlowTests also signs in two independent businesses with separate cookies, alternates venue reads, checks denied cross-business edits and verifies that signing out one owner leaves the other signed in.

Venues belong to the authenticated business. Space names must be unique within a venue, including archived halls. Owners can edit names and capacities and restore archived halls. The database uses tenant row policies and a composite foreign key to keep halls within their own business.
V6 adds space_type and facilities to the existing halls table. The /halls routes remain compatible with previous clients. On update, omitted attributes retain their existing values. An empty facilities list clears the amenities.
V7 adds customers, enquiries and enquiry_spaces. The runtime uses transaction-local owner and tenant IDs. Composite foreign keys keep customers, enquiries and selected spaces within the same tenant. The enquiries.manage permission is initially assigned to OWNER only.
V8 requires PostgreSQL btree_gist. The migration user installs it. A partial exclusion constraint prevents overlapping live space assignments per business. All calendar timestamps represent India local time. The runtime login only receives the booking permissions required for creation and cancellation.
V9 adds quotations with tenant isolation and versioned copies of the event, customer, items and rates. Price-only negotiation preserves these copies. Only the latest revision can be accepted. See the frontend guide for the print workflow.
V10 adds the payments table. The restricted login has no payment update or delete permission. Each entry references the agreed quote and the recording membership. The server serializes entries on the agreement and checks the previous receipt count, amount and request ID. Non-empty references must be unique per business and method.

V11 adds booking stages, activity history, named preparation tasks and equipment tracking. Existing active bookings start at Confirmed. Cancelled bookings remain cancelled. Restart the runtime after migration.

V12 adds tenant-specific stock receipts. Each delivery reference may be used once per item per business. The runtime can read and insert receipt records only.

V13 adds supplier records, optional delivery prices, inventory settings and a recovery log. The migration preserves quantities and starts existing items in General with the piece label, a zero minimum and no estimated cost.

V14 adds a tenant-specific staff directory and optional due dates. Staff profiles do not create accounts or change permissions. Existing name-only tasks remain unlinked until an owner assigns them.

V15 adds optional employee credentials linked to venue_staff. Owners manage these separately from scheduling. Staff sign in with a generated ID. Use a trusted private channel for codes. Reset and revoke invalidate existing sessions on the next server request. Deactivating a staff record also revokes its login. Reactivation requires a fresh code.

V16 adds an optional total direct cost and revision number per booking. Existing bookings start uncosted. The owner can record a cost for a closed booking with an accepted quotation. A stale revision requires refreshing the report.

V18 records successful employee logins and owner-initiated sign-outs from installation onward. In Users & security, expand Employee sign-in activity to view the latest 50 events in IST. The list is a history, not a count of active sessions. Older records remain in PostgreSQL.

Use Sign out all devices on an activated employee to invalidate existing sessions on their next protected request. Already displayed information may remain visible until refresh. A new login with the same password is allowed. To stop future access use Staff and revoke login access instead.

## V19 custom roles

1. Open Users & security and choose Create custom role. Pick a distinct name for this business.
2. Assigned tasks are included. Team tasks allow viewing and completing tasks for other staff across confirmed and preparing bookings. Stock counts and monthly collections are independent read-only summaries.
3. Create the role, then review it in Compare role permissions. Creation alone does not change any employee account.
4. Select the new Access role for an activated employee and confirm Save role. Have the employee sign in again. Check Recent role changes.
5. To remove the extra permissions, assign Staff again. V20 also supports editing permissions for the whole role.

## V20 role edits and task history

Open Users & security → Manage custom roles. Expand a role and review everyone assigned before saving. Changes sign out all employees with that role. Compare role permissions shows the effective choices. Permission change history shows the latest 50 edits and archives. Reassign employees before archiving an unused role. Its name remains reserved.

Staff → Task board and Bookings → Preparation tasks show completion and reopening history from V20 onward. Earlier completions have no recorded actor. Only owners can reopen tasks while the booking is Confirmed or Preparing. The assignee stays the same when a manager completes the task.

## V21 booking and quotation access

Under Users & security → Manage custom roles, expand the role and review its assigned staff. Both permissions start off. Saving an edit ends affected sessions. Sign in again to verify the employee view.

- View active bookings and spaces shows all Confirmed, Preparing and In progress bookings within this business, including start and end times in IST, spaces, event names and guest counts.
- View quotation totals and acceptance status shows the latest revision per enquiry for up to 50 recent enquiries, including offered prices and currency. This works independently of collection access.

Both views are read-only. Avoid putting contact details in event names because employees with these permissions can read them. Owner-only controls still handle booking confirmation, negotiation, acceptance and payments.
