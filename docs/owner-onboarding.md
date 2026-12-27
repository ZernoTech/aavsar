# Owner onboarding for local development

## First sign-up

1. In a PowerShell terminal at the project root, run .\backend\scripts\start-runtime.ps1 and enter the existing aavsar_runtime password. Skip this if port 8082 is already running with V25.
2. Open http://127.0.0.1:8082/owner.html and use Register. Use the same host for the entire session.
3. In a second PowerShell terminal at the project root, the administrator runs .\backend\scripts\issue-code.ps1 and enters the postgres password. Verify the email independently before sharing a code. Enter the owner email and leave the business name blank to approve the pending signup. Check that the returned business is correct. UPDATE 0 means no code was issued.
4. For administrator invitations, skip registration and enter both the verified email and business name in the same script. Supplying a business name replaces any pending request for that address. Never give database credentials to a business owner.
5. Share only the one-time code privately with the verified owner. It expires in 24 hours. Issuing another code replaces the previous one.
6. On Activate, enter the code and choose a new owner password of 15–128 characters. Use a unique password. Sign in using the owner email and password to see the trial end time. Sign out when done.

## Design

Both paths activate one new business and its first OWNER atomically. The 30-day trial begins on activation and lasts 720 hours. An existing account cannot claim another business through this flow. Expiry is reported on the account screen. Expired subscriptions restrict business operations. Owners can request renewal. For manual approvals see [the local ZERNO dashboard](../AAVSAR.md#zerno-super-admin-dashboard). Billing remains separate.

Flyway V3 expects a privileged migration account able to provision rows under forced row security. Run the web server only with the runtime profile. The local database login can invoke narrowly scoped functions for requests, activation and login. Protect that credential as the login function returns password hashes to the application. The app obtains the user and tenant identifiers from the authenticated session and checks active membership on each profile read.

## Verification

Use an isolated PostgreSQL 16 database. Apply V1–V27 as administrator before running scripts/create-runtime.sql on a fresh cluster. For fixture tests set DB_URL to that disposable aavsar_db, supply PGUSER and PGPASSWORD for its test administrator, seed the two sample businesses from src/test/sql/tenant_isolation.sql before the SET LOCAL ROLE statement, and commit those fixtures only in the disposable database. Set DB_PASSWORD for the restricted login, SPRING_PROFILES_ACTIVE=runtime and AAVSAR_TEST_FIXTURES=true before running mvnw.cmd test from backend. Never enable fixtures against a shared database.

Before public launch add verified email delivery, rate limiting, account recovery, an authenticated admin console, HTTPS and subscription enforcement. Keep this development instance on loopback.

## Local migration to V27

From the project root run .\backend\scripts\migrate-local.ps1 in a separate PowerShell window. It runs Flyway via the Spring context test with local postgres credentials. Check backend/target/local-migration.log before restarting the runtime. V26 adds a separate platform service. V27 grants the existing service accounts access to the plan functions. Restart both services after migrating. Use -SetupPlatform only when provisioning the platform role for the first time. The venue runtime has no platform grants. For new installations create the runtime role after applying the migrations.

## Multi-business release check

Run the service under the runtime profile with the restricted login. The startup check inspects public tables with a tenant_id column, including new business tables. Require active and forced row security and deny TRUNCATE. The three authentication tables owner_requests, owner_credentials and staff_access require function-only access. Check the named tables and database grants if startup fails. Keep migration credentials out of the running service.

On a disposable copy only, after passing the two-business fixture tests, disable row security on operating_expenses and grant the runtime login SELECT on the encoded column of staff_access. Run the runtime context test again. Expect startup to fail and name both tables. Discard that copy. This check catches configuration drift at startup. Continue testing policy behavior with different tenants because an enabled policy can still be too broad.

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
