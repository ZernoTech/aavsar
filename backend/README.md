# Aavsar Backend

Java Spring Boot REST API for the Aavsar SaaS platform.

## Owner operations

Each controller validates HTTP input and delegates to a transactional service.
`OwnerTenantContext.bind` sets the authenticated owner and business on the
transaction's database connection. Domain permissions and PostgreSQL row policies
still apply. The owner and tenant IDs come from the signed-in session.

| API | Service | Rules to preserve |
| --- | --- | --- |
| `/api/contacts` | ContactService | Update the enquiry and its space selections together. Existing archived selections can stay. Booked enquiries are protected from edits. |
| `/api/venues` | VenueService | Active spaces and slots are locked while updating pricing. Overnight rates are valid. |
| `/api/calendar` | CalendarService | Lock spaces in stable order. Confirm all spaces, history and follow-up changes together. Intervals can meet at the same minute. |
| `/api/quotes` | QuoteService | Check current rates for new items. Copy the issued snapshot for a price-only revision. |
| `/api/payments` | PaymentService | Lock the agreement first. Identical retries return the original receipt even after later payments. |

## Authentication and subscriptions

The `runtime` profile serves owners and staff. `OwnerSecurity` controls route
access. `AccountService` handles credential lookup, activation and owner password
versions. `EmployeeService` handles staff workspaces. `WorkspaceSessions` tracks
devices and sign-in history. `SubscriptionService` checks access, loads the
owner's plan, usage and history, and submits renewal requests.

`RegistrationService` and `RecoveryService` share `EmailOtp` for registration,
sign-in and password recovery. Keep failed verification attempts committed
even when the HTTP response rejects a code. Registration and invitation
issuance roll back if synchronous mail delivery fails.

Run the `platform` profile separately with its function-only database login.
`PlatformSecurity` checks this isolation at startup. `InvitationService`
handles owner invitations. `PlatformSubscriptionService` handles the business
directory, plan publishing, archiving and renewal approvals.

## Owner booking API

The [calendar package](src/main/java/com/zernotech/aavsar/calendar) contains the
owner booking workflow. `BookingController` maps `/api/bookings` requests, validates
inputs and delegates each operation to one transactional service.

| Service | Responsibility |
| --- | --- |
| BookingService | Booking register, stage transitions, history and preparation tasks |
| StaffService | Staff directory, roles, permissions and account access |
| InventoryService | Stock receipts, reservations, issue, release, returns and recovery |
| ExpenseService | Direct costs, itemised revisions and operating expense changes |
| BookingReportService | Summary and detailed reports, occupancy and operating statements |

Begin each booking or calendar operation with `BookingAccess.authorize`, `lock` or
`lockAtStage`. These methods require a transaction. They set the current user
and business from the authenticated principal on that transaction's connection.
The lock methods also hold the booking row until commit or rollback. When both
booking and stock locks are needed, lock the booking first.

Reports use a read-only repeatable-read transaction. `ReportPeriod` includes
both dates and converts the last date to the following midnight for timestamp
queries. Keep receipt dates, event start dates and event overlap distinct.

Run `Check Aavsar.cmd` from the repository root. The backend suite uses temporary
PostgreSQL databases and local email previews. `OwnerFlowTests` exercises the
multi-day workflow across two businesses, including competing reservations,
simultaneous payments and failed stock receipt rollback.
