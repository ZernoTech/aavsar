# Aavsar | Project and operations guide

**ZERNO Technologies · Internal operations for banquet halls and event venues**

Aavsar helps a venue team handle an event from the first enquiry through payment, equipment return and closeout. Customers can continue to negotiate and pay offline. Owners use the management dashboard. Employees sign in to a smaller workspace that reflects their permissions.

**Scope of this edition.** This guide covers the local workspace through Flyway V31. V21 introduces separate read-only booking and quotation permissions. A checkout of V20 will lack the two employee viewing permissions described below. Check the migration files in your checkout before following version-specific steps.

| What you want to do | Start here |
|---|---|
| Understand the product and architecture | [System overview](#system-overview) |
| Install on a fresh Windows machine | [First installation](#first-installation) |
| Start an existing installation | [Daily startup](#daily-startup) |
| Register a business and configure spaces | [Owner onboarding](#owner-onboarding) |
| Run an event from enquiry to closure | [A two-day booking](#a-two-day-booking) |
| Set up employees and test access | [Staff and permissions](#staff-and-permissions) |
| Interpret reports | [Reports and reconciliation](#reports-and-reconciliation) |
| Find the implementation and release history | [Developer map](#developer-map) |
| Test or diagnose problems | [Verification](#verification) and [Troubleshooting](#troubleshooting) |
| Plan the next release | [Remaining work](#remaining-work) |

## System overview

Each business is a tenant. Its venues, staff, customers, quotations, bookings, inventory and payments belong to that business. A business can run several venues and assign several spaces to one event. A proposed customer subdomain is a future idea. Public venue listings, websites and customer self-booking are outside the operational MVP.

```mermaid
flowchart LR
    O[Owner dashboard] --> P[Same-origin API proxy]
    E[Employee workspace] --> P
    P --> S[Spring Boot and Spring Security]
    S --> R[Restricted database login]
    R --> D[(PostgreSQL)]
    M[Administrator running Flyway] --> D
```

| Layer | Implementation | Local endpoint |
|---|---|---|
| Frontend | React 19, TypeScript, Vite | [Owner and employee app](http://127.0.0.1:5173) |
| Backend | Java 21, Spring Boot 4.1.1, Spring Security, JDBC and JPA | [Health](http://127.0.0.1:8082/api/health) |
| Database | PostgreSQL 16, Flyway, tenant policies and scoped functions | 127.0.0.1 port 5432, database `aavsar_db` |
| Tests | Maven wrapper, Spring integration tests, Playwright | Disposable database and mocked browser journeys |

The browser uses session cookies and CSRF tokens. Vite forwards `/api` to the backend. The server derives identity from the authenticated session. Owner operations check active membership and tenant context. Employee operations use the employee, business and current login generation to determine access. The database applies tenant policies and scoped functions. Hiding a button alone cannot enforce a permission.

## First installation

Use these steps for a **fresh local development environment**. If Aavsar already runs on your machine, skip to [Daily startup](#daily-startup). Use a separate local database cluster for development. Back up any existing business database before upgrading.

### 1. Prepare the workstation

Install Git, PowerShell, JDK 21, Node.js 24 with npm, PostgreSQL 16 with its command-line tools, and Microsoft Edge for browser tests. Ensure the PostgreSQL service is running and the database administrator can install `btree_gist`. Run from PowerShell.

```powershell
git clone https://github.com/ZernoTech/aavsar.git
Set-Location aavsar
java -version
node --version
npm --version
psql --version
git status -sb
```

All commands below start at the repository root unless a directory change is shown. Open each additional terminal in that root. The bundled Maven wrapper uses offline mode in the local scripts, so populate the Maven cache on the first installation.

The wrapper checks new Maven 3.10.0 ZIP downloads against the SHA-256 in `backend/.mvn/wrapper/maven-wrapper.properties`. It reuses an existing installation without rechecking it. Use a fresh `MAVEN_USER_HOME` for release verification and install `unzip` on Unix so the wrapper uses the pinned ZIP. See [local security checks](docs/SECURITY_AUDIT.md#low-priority-fixes) for the offline regression.

```powershell
Push-Location backend
.\mvnw.cmd -DskipTests package
Pop-Location
Push-Location frontend
npm ci
Pop-Location
```

### 2. Create the database and apply the schema

Only create the database if it does not already exist. The migration script prompts for the local `postgres` administrator password. Keep credentials out of source files, screenshots and chat.

```powershell
createdb -h 127.0.0.1 -p 5432 -U postgres aavsar_db
.\backend\scripts\migrate-local.ps1
Get-Content .\backend\target\local-migration.log -Tail 15
```

Wait for `BUILD SUCCESS`. Check the latest applied migration with a read-only query.

```powershell
psql -h 127.0.0.1 -U postgres -d aavsar_db -c "SELECT version, description, success FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 5"
```

### 3. Provision the restricted login once

On a fresh cluster, complete Flyway migrations V1 through V37 before creating either service role. Keep `check-role-schema.sql` beside both setup scripts and run them with `psql -X -f`. Setup stops before creating a login if the database, migration history or required objects do not match. Resolve any mismatch using the reviewed migrations and matching scripts. Never edit history to force a match. The runtime script prompts twice for a new password. Store it securely. An existing role still causes setup to stop.

```powershell
psql -X -h 127.0.0.1 -U postgres -d aavsar_db -f .\backend\scripts\create-runtime.sql
```

For an existing installation, use the migration script to apply new versions and restart the backend. Do not recreate the runtime login or edit applied migration files.

## Daily startup

**Terminal 1 — backend.** Run the script and enter the existing `aavsar_runtime` password. Leave the terminal open.

```powershell
.\backend\scripts\start-runtime.ps1
```

**Terminal 2 — frontend.** Leave this terminal open as well.

```powershell
Set-Location frontend
npm run dev
```

**Terminal 3 — verify.** Both requests should report `UP`. Open [Aavsar](http://127.0.0.1:5173) using the same hostname throughout the session.

```powershell
Invoke-RestMethod http://127.0.0.1:8082/api/health
Invoke-RestMethod http://127.0.0.1:5173/api/health
```

To stop development servers, press Ctrl+C in each server terminal. Leave PostgreSQL running if other applications use it.

## Owner onboarding

1. Open **Register** in the local app or [owner activation page](http://127.0.0.1:8082/owner.html). Submit the business and owner details.
2. The local administrator verifies the email independently and runs `.\backend\scripts\issue-code.ps1`. Enter the administrator password and verified owner email. Leave the business name blank to approve an existing signup. Providing a name starts an administrator invitation and replaces any pending request for that address.
3. Verify the business shown. Share only the one-time code privately. For dashboard approval, local previews and authenticated SMTP see [owner invitations](docs/owner-onboarding.md). Codes expire after 24 hours and a replacement invalidates the previous code.
4. The owner selects **Activate**, enters the code and sets a unique password of 8–16 characters with an uppercase letter, a number and a special character. Activation starts the 30-day trial. Sign in and check **Account** for the business identity and expiry. Billing and paid-plan enforcement remain separate work.
5. Open **Venues & spaces**. Save the venue name and address, then add each hall, lawn, room or other rentable space. Record capacity and facilities. Availability and physical inventory are tracked separately.
6. Open **Pricing & slots** for each active space. Add local start and end times, currency and base rent. An earlier end time indicates an overnight slot. Equal times are invalid. Add packages with the full rental price and inclusions. A package total replaces the base rate for that selection.
7. Add staff records and opening inventory before assigning work or reserving equipment. See [Staff and permissions](#staff-and-permissions).

## A two-day booking

Use a disposable business for practice. The following amounts and dates are illustrative. **Avoid entering sample payments against real accounts.** The current receipt register has no correction or refund workflow.

| Example | Value |
|---|---|
| Event | Family reception, 250 guests |
| Spaces | Main hall and lawn |
| Dates | 12–13 April 2027, including evening use on day two |
| Rental | Two rentals at ₹25,000 each |
| Extras | ₹10,000 for furniture and décor |
| Standard total | ₹60,000 |
| Negotiated total | ₹55,000 |
| Advance | ₹15,000 |
| Remaining balance | ₹40,000 |

### 1. Capture the enquiry

Choose **New booking** from Overview, Bookings or Calendar. Search for an existing customer before adding one. Record the customer name and phone in the contact fields. Use a descriptive event name because staff with event access can see it. Enter both inclusive dates, expected guests, preferred spaces, enquiry source and follow-up date. Save the enquiry.

**Customers → Follow-ups** lists calls due today and overdue in India time. Closing an enquiry clears its follow-up. The list does not send reminders automatically.

### 2. Check both days and all spaces

Select **Check availability** on the enquiry. Review each selected space and the exact start and end times, including overnight use. If a rental ends at 1 am after the second evening, its end is 14 April at 01:00. Recheck after changing any selection.

A free result is a point-in-time check. PostgreSQL prevents overlapping reservations for the same tenant and space. The end boundary is exclusive, so the next booking can start when the prior one ends. Allow extra time for setup and cleanup where required.

### 3. Quote and negotiate

1. Choose **Open quotations** or **Review quotation**. The alternate path is **Customers → Enquiries → Quotations**.
2. Select the currency and rates. Enter the number of rentals manually. Include accessories on separate lines. Quoting furniture does not reserve stock.
3. Save the first revision. Use **Negotiate price** to preserve earlier rates while changing the offered total. Use **New itemised revision** if the scope changes.
4. Check customer-facing terms and keep private notes separate. Use **Print / Save PDF** to share the agreed details.
5. Select **Mark agreed** only after the customer accepts the latest revision. This locks the agreed price.

### 4. Record an advance and confirm

Open **Payments & receipts**. Verify the agreed revision, currency and previous receipts. Enter only funds actually collected, the received date, method and optional reference. Choose **Record & issue receipt** and print or save the receipt. A zero-total event needs no advance.

Choose **Review booking** from the receipt. Review the date range, spaces, balance and fresh availability result. Select **Confirm booking** to reserve the spaces. If a conflict appears, resolve it before proceeding. Refreshing or leaving the guided flow may discard unsaved selections. A quotation or payment alone never reserves the venue.

### 5. Prepare, issue and run the event

Open **Bookings → View booking**. The usual lifecycle is **Confirmed → Preparing → In progress → Completed → Closed**.

| Action | What to verify |
|---|---|
| Start preparation | Dates, spaces and agreed scope match the customer request. |
| Add preparation tasks | Choose an active assignee, description and optional due date. |
| Reserve equipment | In **Equipment & supplies**, select existing stock or a section and item type. Distinguish total owned from units needed for this event. |
| Issue or release | Issue what leaves storage. Release unused reservations. Resolve open tasks before starting. |
| Start event | Verify the booking is ready and no outstanding preparation blocks remain. |
| Complete event | Record the physical outcome for every issued item. |
| Close booking | Reconcile stock, collect the remaining balance, issue receipts and review history. |

Example inventory reconciliation for 100 issued chairs: 95 returned + 3 damaged + 2 missing + 0 consumed = 100. Only the 95 returned units rejoin usable stock. Use the consumed category for supplies actually used up.

**Cancellation.** Before the event starts, account for issued equipment and confirm cancellation through Calendar. This releases reserved spaces and keeps the booking record. Existing receipts remain. Handle refunds separately. To reschedule, check alternative dates before cancelling because cancellation and reconfirmation are separate operations.

## Staff and permissions

### Invite and assign

1. Under **Staff → Directory**, add the staff name, job title and optional phone. A scheduling record can receive tasks without a login.
2. Expand **Login access** for an active employee. Issue a login, then privately share the staff ID and one-time activation code with the intended employee.
3. In a separate browser session, the employee chooses **Activate staff**, sets a password and signs in with their staff ID.
4. Under **Users & security**, select an activated employee, choose **Access role** and confirm **Save role**. One employee has one role. The job title is descriptive.
5. After any role change, have the employee sign in again. Review the assignment under **Recent role changes**.

### Access matrix

All employee roles include their own assigned tasks. The business owner manages access, the complete booking lifecycle, customer records and financial operations.

| Employee role | Team tasks | Stock counts | Monthly collections | Active bookings | Quotation totals |
|---|---|---|---|---|---|
| Staff | No | No | No | No | No |
| Event manager | Yes | No | No | No | No |
| Stock viewer | No | Yes | No | No | No |
| Accounts viewer | No | No | Yes | No | No |
| Custom role | Optional | Optional | Optional | Optional since V21 | Optional since V21 |
| Suggested Floor Manager | Yes | Yes | No | Yes | No |

Team access allows viewing and completing tasks assigned to others on Confirmed and Preparing events. Stock shows physical counts. Collections show month-to-date amounts by method and currency. These summaries are read-only.

**V21 active bookings** show all Confirmed, Preparing and In progress events for the business, with event names, spaces, guest counts and start/end times. **V21 quotation totals** show the latest revision for up to 50 recent enquiries, with offered price, currency, issue time and acceptance status. These are separate permissions. Quotation access exposes pricing even when collections are disabled. Neither grants negotiation, booking confirmation or payment entry.

### V22 booking stage management

Under **Users & security → Manage custom roles**, expand a role and enable **Manage booking stages**. Save and confirm. This includes viewing all active bookings across the business. It starts disabled, even for roles that already have booking access. To remove stage controls while retaining read-only access, leave **View active bookings and spaces** checked.

After signing in again, open **Active bookings**. Check the spaces, event and full date range before confirming each change. **Start preparation** moves Confirmed to Preparing. **Start event** requires all tasks done and all reserved items issued or released. **Complete event** moves In progress to Completed and removes it from the active list. The owner can see the employee in booking history and handles settlement and closure. Employees cannot reverse these changes. Use a disposable booking for training.

### Edit or remove access

- **Create custom role** starts with assigned tasks. Select only the extras required. Check **Compare role permissions** after saving.
- **Manage custom roles** lets the owner change permissions for everyone assigned to the role. Review the staff list before saving. The change invalidates affected sessions. Existing role names stay fixed.
- **Permission change history** records edits and archives. Reassign employees before archiving an unused role. Its name remains reserved.
- **Employee sign-in activity** lists the latest 50 successful employee sign-ins and owner sign-outs in IST. This history cannot identify every currently connected device.
- **Sign out all devices** invalidates existing sessions on their next protected request. The same password can be used again. **Revoke access** blocks future login. Resetting or revoking clears additional role permissions.

### Verify task history with two employees

In a test business, assign “Arrange 100 chairs” to a helper. Sign in separately as a floor manager with team access. Open **Team tasks → Open**, confirm the helper is the assignee and select **Mark complete**. Confirm the action.

As owner, open **Staff → Task board**, select the helper, choose **All** and refresh. Expand **Task history**. The helper remains assigned and the floor manager appears as the person who completed the work. Use **Reopen task** while the booking is Confirmed or Preparing, then repeat the completion. Both actions should appear with actor and time. Earlier completions from before V20 have no attributable actor.

## Event expenses

1. As owner, open **Expenses** and search by customer, event, booking ID or date. Choose a closed event with an agreed quotation. The expense currency follows the quotation.
2. Select **Itemise expenses**. Review the existing direct cost first. A combined total has no known line items, so enter its full breakdown once. Never enter the original total as an extra expense.
3. Enter a category, expense date and positive amount for each item. Verify the date, which defaults to the event start. Add optional payee and description details. Use **+ Add expense** for additional lines, up to 100 per revision.
4. Check category totals and contribution before overhead. For a test event with sales of ₹90,000 and existing costs of ₹30,000, lines totalling ₹30,000 preserve the ₹60,000 contribution.
5. Select **Save expenses** and confirm replacement of the combined total. Use **Review expenses** to correct the breakdown later. **Expense history** preserves earlier itemised revisions, the previous total, owner ID and save time.
6. Run Reports for the event start date. Itemised totals feed Event contribution. The old single-cost field is disabled for that event. Expense dates document when costs occurred. The contribution report still follows event start dates.

Saving a breakdown records costs only. It does not pay vendors or change customer receipts. Vendor balances and statutory net profit reporting remain future work.

## ZERNO Super Admin dashboard

This local operator console has a separate login, database role, port and session. Keep it on loopback. Production deployment needs named operator accounts, MFA, an isolated host, secret management and an audited access policy.

1. For the first local installation run `./backend/scripts/migrate-local.ps1 -SetupPlatform` in PowerShell. Enter the postgres migration password and then create the aavsar_platform database password twice. Check for COMMIT. Only run this provisioning switch once per local cluster.
2. On Windows double-click `Start ZERNO.cmd`. Choose a unique local browser password of 8+ characters on first launch. Windows DPAPI protects it under the current user in %LOCALAPPDATA%\ZERNO\Aavsar\platform-login.dpapi. Enter the separate platform database password at server startup and leave the window open. To rotate the browser password, stop the platform server and run `./backend/scripts/start-platform.ps1 -ChangePassword`.
3. Visit [ZERNO](http://127.0.0.1:8083/) and sign in as **zerno** using the browser password from the terminal. Filter by **Pending renewal** and check the business ID and request date. Only subscription information is shown.
4. Approve only after independent verification. Check the last included day in India. An invoice or ticket reference is optional. The term must extend existing access. Confirmation immediately activates the business and clears the pending request. A duplicate approval cannot repeat the change. Check **Approval history** and refresh the owner's Account page. This records no customer receipts or platform revenue.
5. Sign out. The console uses a single local operator identity. History records that identity, time, reference and term. Do not use real payment details in references.

For regression tests use a disposable cluster with both roles and two test businesses. Set a pending renewal for Rose Hall alone. With the platform profile, its database password, a fresh ZERNO_SECRET of at least 24 characters and AAVSAR_PLATFORM_FIXTURES=true, run PlatformTests separately from the runtime suite. Never enable either fixture flag for customer data.

## Subscription plans and pricing

Open **Subscription plans & pricing** in ZERNO. Publish a name, Monthly or Annual period and the full price in INR. No prices are seeded. Use the same name with different periods to offer two terms. Archive a price and republish to change it. This catalogue is shared by all businesses.

Owners refresh **Account**, select a renewal plan and request review. With no published plans the manual request flow remains available. The request saves the name, period and price. Archiving cannot change pending terms or approved history. Existing manual terms retain their dates without a retroactive price. If a pending manual request has no plan, publish the offer first. The owner can then choose it under Account and select **Attach plan to request**. Refresh Super Admin before approving. This updates the request timestamp and leaves paid access unchanged until approval.

For plan requests, ZERNO verifies payment independently and approves the calculated last day. The approval number is automatic. The term starts today in India or after current coverage, whichever is later. Partial days of existing coverage round up. Calendar months clamp to the last valid date. A monthly renewal of access through 23 January 2028 covers 24 January through 23 February 2028. This workflow records terms only. It does not charge a card, issue a tax invoice, renew automatically or change feature permissions.

## Owner history and capacity

Open **Account → Aavsar subscription** to see the approved plan, paid-through date in India, remaining days and active space and staff counts. Expand **Subscription history** for approved terms. Refresh plans after changing spaces or staff to reload the counts.

Each approval receives a number such as RPB-28122026-0001. The prefix comes from the business name at the first approval or migration. Matching initials receive a suffix such as RPB2. The date is the approval date in India (DDMMYYYY). Each business has a separate serial starting at 0001, continuing across dates and expanding after 9999. Earlier approvals use their original approval dates and chronological order. The database retains the old V29 identifiers. The optional external reference stays in the admin history and may repeat. The approval number is separate from payment receipts and tax invoices.

When publishing a plan, enter optional positive whole-number limits for active spaces across all venues and active staff records including people without logins. Blank means unlimited. Existing offers are unlimited. Archive and republish to change an offer for future requests. Existing terms and pending offers keep their saved limits. On approval the new limits take effect immediately, even for early renewals. Existing records remain available. At or above capacity additions and reactivations are blocked until usage falls below the limit or an appropriate new term is approved.

### Testing the active limits

Use a separate empty test business in a local test installation. Published plans appear for every owner. Leave existing Silver accounts alone.

1. Publish a temporary monthly plan with a space limit of 2 and a staff limit of 2. Request it from the test owner account, approve in Super Admin and refresh Account. Check both counters show 0 / 2. Archive the test offer after approval to prevent further requests.
2. Create a venue and add Space A and Space B. Try Space C. Expect a limit message. Archive unused Space B and add Space C. Restore B while full to check the same restriction. Archive C before restoring B.
3. Add two staff records under Staff → Directory. A third should be refused even without login access. Deactivate an unassigned test employee, add the third, then try reactivating the inactive employee. Expect the same limit message. Deactivate the third before retrying.
4. Refresh Account. Both counts should be 2 / 2. A different business should retain its original usage and plan.

## Business subscriptions

Open **Account → Aavsar subscription**. Each business keeps its original 30-day trial. The server uses the database clock and exclusive expiry timestamps. Paid terms replace trial access. An optional grace period extends paid access. Suspended and Cancelled override dates. Businesses without trial or paid dates have expired access.

Trial, Active and Grace period allow normal work subject to existing roles. Expired owners can sign in and request renewal. Suspended and cancelled owners should contact ZERNO. Staff cannot use business operations during a restriction. Refresh the page to see changes.

**Request renewal** records a single pending timestamp for ZERNO review. It does not send email, collect money or change access. ZERNO can approve a renewal from the local console. Grace and hold changes still require platform database administration. Prices are managed by ZERNO. Automatic grace periods and billing integration remain future work. Keep this workflow in testing until platform administration and audited approvals are available.

## Operating expenses and profit and loss

1. As owner, open **Expenses → Operating expenses**. Record shared costs here. Keep costs specific to a booking in Event expenses to avoid counting them twice.
2. Enter the category, description, amount, currency and first expense date. Choose Once, Monthly or Yearly. The optional end date includes that day.
3. Save and review the reporting month or year. A monthly expense starting 31 January uses the last day of February and returns to 31 March. Schedules calculate expenses for the selected dates, including future dates. They never initiate payments.
4. In the register, void a mistaken one-time entry or stop a schedule from the first date to exclude. Earlier occurrences remain. Stopping is permanent. Enter a replacement if needed.
5. In **Reports**, run the same period and check **Profit & loss**, also available in Excel and CSV. Each currency has a separate result. Closed sales use event start dates and collections use payment dates. Missing direct costs on a closed event keep the result incomplete.

For example, ₹90,000 closed sales less ₹30,000 direct costs gives ₹60,000 event contribution. Subtracting ₹30,000 of shared operating costs gives ₹30,000 operating profit for the period. This management estimate includes scheduled expenses even if unpaid.

## Reports and reconciliation

Use **Overview** for daily operations and **Reports** for a period of up to 366 inclusive days. Keep currencies separate.

| Measure | Interpretation |
|---|---|
| Collections | Payments grouped by received date. |
| Closed sales | Agreed value of closed events grouped by event start date. |
| Outstanding balance | Agreed amount less recorded payments. |
| Enquiry conversion | Enquiries first recorded in the period that lead to a non-cancelled booking. A multi-space booking counts once. |
| Event contribution | Agreed value less recorded direct cost, before overhead. A blank cost is unknown. Zero means verified zero. |
| Team performance | Review assigned, completed and overdue tasks. Check task history for the actual completing employee. |

Use the previous-year comparison to review seasonal changes. CSV and Excel exports cover the full reporting period. The on-screen outstanding filter does not limit those exports. Protect downloaded customer and financial records.

## Developer map

| Location | Purpose |
|---|---|
| [Product vision](docs/product-vision.md) | Product boundaries, workflows and tenant expectations |
| [Owner onboarding](docs/owner-onboarding.md) | Administration, test fixtures and local deployment notes |
| [Frontend guide](frontend/README.md) | Detailed screen-by-screen instructions |
| [React source](frontend/src) | Main navigation, venues, pricing, contacts, calendar, quotes, payments, bookings, inventory, staff, employee views, security, analytics and exports |
| [Spring Boot source](backend/src/main/java/com/zernotech/aavsar) | Authentication, tenancy, venues, contacts, calendar, bookings, quotations and health |
| [Flyway migrations](backend/src/main/resources/db/migration) | Ordered schema, constraints, database functions and grants |
| [Local scripts](backend/scripts) | Migration, restricted login setup, runtime launch and owner invitations |
| [Backend tests](backend/src/test) and [browser journeys](frontend/tests/owner.spec.ts) | Integration and UI regression coverage |
| [Animated pitch](docs/presentations/Aavsar-Animated-Pitch.pptx) | Presentation for a product walkthrough |

### Database milestones

Flyway versions cover database changes. Frontend work and the pitch deck are tracked separately in Git.

| Version | Change |
|---|---|
| V1 | Initial schema check and Flyway baseline |
| V2 | Businesses, users, membership, roles and permissions |
| V3 | Owner signup, invitation and activation |
| V4–V6 | Venues, halls, rental pricing, slots, packages, types and facilities |
| V7 | Customers, enquiries and follow-ups |
| V8 | Calendar, multi-space reservations and overlap protection |
| V9 | Quotation snapshots, revisions and acceptance |
| V10 | Payment receipts |
| V11 | Booking operations, tasks and equipment |
| V12–V13 | Stock receipts and inventory controls |
| V14–V15 | Staff assignments and employee login access |
| V16 | Event direct costs for contribution reporting |
| V17–V18 | Staff roles, sign-in events and forced sign-out |
| V19 | Tenant-specific custom roles |
| V20 | Shared role editing, archival and task history |
| V21 | Separate employee views for bookings and quotation totals |
| V22 | Optional staff permission to start preparation, start and complete an event, with employee attribution |
| V23 | Owner-managed itemised direct expenses and event cost revision history |
| V24 | Operating expenses, recurring schedules and profit and loss by currency |
| V25 | Subscription access checks and owner renewal requests |
| V26 | ZERNO subscription directory and audited manual approvals |
| V27 | Monthly and annual INR plans, saved prices and calculated renewal terms |
| V28 | Owner selection for pending manual renewals and stale approval protection |
| V29 | Unique approval numbers, owner history and active staff and space limits |
| V30 | Business initials, IST approval date and business-specific serial numbers |
| V31 | Super Admin owner invitations, email previews and resend cooldown |

A customer can have many enquiries. Each enquiry can have multiple quote revisions and at most one accepted quote. Payments link to the agreed quotation. Bookings link to enquiries, reserved spaces, stage history, tasks and stock allocations. Staff access links a worker to the business and their effective role. Preserve tenant keys across joins, reports and exports.

## Verification

### Automated checks

From the root, with the development server running and Edge installed, run the frontend build and browser suite.

```powershell
Push-Location frontend
npm run build
npm test -- --timeout=60000
Pop-Location
git diff --check
git status -sb
```

Browser tests use mocked API responses. They verify layouts and interactions. Database enforcement requires integration tests with a **disposable PostgreSQL cluster**. Follow the [fixture instructions](docs/owner-onboarding.md#verification), apply the migrations, create the restricted login and load the two test businesses. Run `.\mvnw.cmd -o test` from `backend` using the runtime profile and fixture environment. Never enable fixture mode on a shared or live database.

At the V21 development checkpoint, three backend tests and nine browser tests passed. The local health checks returned HTTP 200 and a signed-out request to `/api/bookings/security` returned 401. Re-run the checks after changes.

### Release checklist

- [ ] Fresh database installation and upgrade from the previous version both succeed.
- [ ] Two businesses cannot read, edit, assign or export one another’s records.
- [ ] Overlap on either day of a multi-day reservation blocks confirmation for the affected space.
- [ ] The accepted price, receipts and outstanding balance reconcile in one currency.
- [ ] Reserved quantities reflect concurrent events and all issued units reconcile at return.
- [ ] Staff can access only their granted views. A role downgrade invalidates prior sessions.
- [ ] Booking-only access hides quotation prices. Quotation-only access hides the booking schedule and collections.
- [ ] Task history distinguishes the assigned employee from the person completing the task.
- [ ] Review staged changes, exclude secrets and local logs, then verify the pushed commit against the intended branch.

## Troubleshooting

| Symptom | Check |
|---|---|
| PostgreSQL authentication failed | Match the prompt to the login. Migration and owner-code scripts use `postgres`. The backend uses `aavsar_runtime`. The app login is separate. |
| Frontend opens but requests return 502 | Check the direct 8082 health URL and `backend/target/owner-runtime.log`. Start the backend if it is offline. |
| Migration failed | Inspect `backend/target/local-migration.log` and the Flyway history. Fix the reported issue before restarting. |
| Maven cannot resolve an artifact offline | Populate the wrapper cache with an online build, then repeat the script. |
| Owner code missing | Verify the signup email and ask the local administrator to issue a code. An expired or replaced code cannot be reused. |
| Employee sees unexpected prices | Check the assigned role and both financial permissions in the comparison matrix. Save corrections and sign in again. |
| No open tasks | Check the booking stage, assignee, team permission and Done tab. Refresh before concluding a task is missing. |
| No Reopen task button | Verify the owner is signed in and the booking is Confirmed or Preparing. |
| Payment request timed out | Refresh payment history and reconcile the reference before recording anything again. |

## Remaining work

The following items are proposed work. They are not commitments or activated features.

1. **Delegated operations.** Separate permissions for booking creation, edits, confirmation, cancellation, quotation preparation, negotiation, acceptance and printing. Add server checks and audit tests for each action.
2. **Financial and inventory controls.** Separate payment and stock write permissions. Design corrections, refunds, reversals and approvals with traceable history.
3. **Account security.** Plan verified email delivery, password recovery, failed-login controls and multifactor authentication.
4. **SaaS operations.** Define plan entitlements, named operators, billing, support workflows and tenant administration.
5. **Production readiness.** Rehearse backup restoration, migration rollback procedures, HTTPS deployment, secret management, monitoring, export handling and incident recovery. Local test success alone does not establish deployment readiness.

Keep the internal venue workflow as the priority. Public venue discovery and marketing websites remain a separate future initiative.
