# Aavsar owner workspace

1. Start the restricted backend with the instructions in [owner onboarding](../docs/owner-onboarding.md). Keep it on 127.0.0.1 port 8082.
2. In this directory run `npm ci` with Node 24 and then `npm run dev`.
3. Open http://127.0.0.1:5173 in the same browser as the backend. Sign in using owner credentials if needed. Vite forwards /api requests to Spring Boot, which handles sessions and CSRF.
4. Open **Venues & spaces**. Confirm the name and address, then select **Save venue**. Choose a space type, enter the name and guest capacity, select facilities and choose **Save space**. The first forms can reuse a local draft. Saving writes to PostgreSQL. The original browser draft stays on this device.
5. Use **Add venue** for another location or **Add space** under a venue. Archived spaces keep their names and can be restored. Only active spaces count toward capacity.
6. Open **Account** to check the email, role and trial dates.

Run `npm run build` for type checking and a production bundle. Deploy behind a same-origin reverse proxy for /api. The Vite development proxy is local only.

With Microsoft Edge installed, use `npm test` for the phone and desktop journeys. Playwright starts an isolated Vite server on port 5174 with no API proxy. The tests mock authentication and business requests. For the full frontend and backend checks, see [Verification](../docs/owner-onboarding.md#verification).

## Phase 5 performance checks

Run these commands from `frontend` with Node 24. The development and production test servers both use port 5174, so run the suites separately.

1. `npm run build:check` creates the production bundle and checks compressed JavaScript sizes. The script follows static imports in Vite's manifest and counts each file once per screen. It excludes fonts, styles, API data and subsequent navigation.
2. `npm run test:production` includes that build check, then runs Playwright against the local preview with mocked business APIs. It also checks that Reports loads on demand and that a failed download leaves navigation available.
3. `npm test` runs the same journeys against the development server. Neither test server has an API proxy.

The initial budgets in `scripts/check-bundles.mjs` allow some growth over the first split build. Review unexpected increases for imports that load a whole editor, report or export library on the overview. Compare measurements with the same Node version. These are compressed size checks. Measure actual loading times against a deployed staging environment separately.

For deployment, publish the generated assets before switching the entry HTML. Keep previous hashed assets available for open tabs during rollout. Revalidate the HTML on new visits and reserve long-lived immutable caching for content-hashed assets. The **Reload Aavsar** action recovers from a missing module by requesting a fresh entry page.

## Frontend structure

- `src/main.tsx` mounts React. `App.tsx` chooses sign-in, employee, paused owner or active owner views. Changing the business ID remounts the owner workspace and clears its local state.
- `src/auth/` contains the form screens, OTP and password flows, authentication requests and session checks. Focus and idle checks use the background header. Signing out cancels any pending session check.
- `src/workspace/Dashboard.tsx` keeps each page label and icon together. Its navigation state carries an enquiry ID into Calendar or a booking ID into Bookings. Keep record data inside the relevant page.
- `src/workspace/Screen.tsx` handles loading and recovery for deferred screens. Overview uses `BusinessSummary` and `VenueSummary` independently of the full Reports and Venues pages.
- `src/workspace/Account.tsx` and `Subscription.tsx` display subscription and session controls. The backend enforces access, tenant ownership and plan limits.
- `src/venues/` contains venue and space forms, filters and labels. The customer editor can retain an archived preference. Calendar only selects active spaces for new reservations.
- `src/contacts/directory.ts` defines the customers, enquiries and preferred spaces shared by Contacts and Calendar. Form submission keeps each enquiry linked to its customer.
- `src/calendar/` separates the month grid from availability checks and booking review. Enquiry dates include the final day. Reservations end at an exclusive time. Each booking counts once per day even when several spaces are reserved.
- `src/bookings/model.ts` describes preparation and closeout requirements. The detail view uses these to explain blocked actions. The server checks each transition again.
- `src/billing/` keeps drafts separate from saved quotations. Print views use the customer snapshot and the balance recorded on each receipt. An interrupted payment requires a ledger refresh before retrying.
- `src/inventory/` groups stock movements and deliveries by item. Availability uses the peak simultaneous allocation across the chosen period. An event ending at the next event's start releases capacity at that boundary.
- `src/staff/` derives task status and overdue counts from the booking stage and IST date. The directory, task board and performance summary share this calculation.
- `src/expenses/` separates itemised event costs, saved revisions and operating expense entry. Both the operating register and reports use the same profit and loss view.
- `src/reports/` holds the report model, date range loading, event contribution and operational sections. Print and file exports use the last successfully loaded result for the submitted range.
- `src/workspace/subscription/` separates renewal choices and downgrade warnings from the approved term and history. The last covered day is calculated in IST from the exclusive term end.
- `src/security/` shares permission names and flags across role creation, editing and comparison. Archived roles remain available to history. The server enforces business access and role changes.
- ZERNO serves `platform.html` and `platform/ui/` from `backend/src/main/resources/static/` under the platform login. Package them together. The dashboard uses its own session and CSRF token.
- `src/api.ts` handles JSON reads and writes for these workflows. It obtains a fresh CSRF token for each write and leaves status-specific messages to the screen.

Run `npm run build` and `npm test` from `frontend`. The browser suite uses a separate Vite server on port 5174 with mocked API responses. Run `npm test -- workspace.spec.ts` for account switching and sign-out checks.
Run `npm test -- operations.spec.ts` for space limits, archived preferences, multi-day reservations and booking closeout.
Run `npm test -- records.spec.ts` for historical quotation printing, interrupted payments, back-to-back stock reservations, cancelled tasks and conflicting expense revisions.
Run `npm test -- administration.spec.ts platform.spec.ts` for report failures, withdrawn plans, custom role conflicts, owner invitations and renewal approval. The platform tests load the actual HTML, CSS and JavaScript files and mock the platform API.

## Space pricing and packages

1. Open **Venues & spaces** and choose **Pricing & slots** beside an active space.
2. Select **Add time slot**. Start with Morning, Evening or Full day. Adjust the name, venue-local times, currency and base rent, then save. An earlier end time means the following day. Equal times are invalid.
3. Select **Add package** under the slot. Enter a name, inclusions and the full rental total in the slot currency. For example, base rent of 25,000 and a package total of 32,000 means the package costs 32,000 altogether. Changing the base rate leaves existing package totals unchanged.
4. Use **Edit slot** or **Edit package** to adjust terms. Currency is fixed after creation. Archive and restore options retain their prices. Archived names and time ranges stay reserved.

Slots are reusable rental options. Full-day options may overlap shorter options. These controls do not reserve dates, prevent conflicting bookings or calculate taxes. Amounts support two decimal places.

## Finding the right space for an enquiry

Use **Space type**, **Minimum guests** and **Facility** together to narrow the list of active spaces. For example, choose Lawn, 300 guests and Parking. Clear the filters to restore all spaces, including archived records. These filters describe space suitability only. They do not check calendar availability.

Existing halls start as Banquet hall. Use **Edit** to change the type, capacity and facilities. The record keeps its ID, rental rates, packages, time slots and archive state. The supported types are banquet hall, lawn, conference room, function room, room, terrace and other event space. Facilities describe the space and do not reserve inventory.

## Guided booking

1. Choose **New booking** from Overview, Bookings or Calendar. Use an existing enquiry, choose **Find customer** for returning customers or **Add customer** for first-time visitors.
2. Save the enquiry with an event name, both dates, guest count and preferred spaces. Select **Check availability** on its card. Aavsar checks preselected spaces automatically. Change the selection or times and check again if needed.
3. When the spaces are free, follow **Open quotations** or **Review quotation**. Create or negotiate the price, then **Mark agreed** only after acceptance. Use **Payments & receipts** for an actual advance. A zero price needs no payment.
4. From the receipt, choose **Review booking**. The guided review keeps your selected spaces and times while you work on the quote and payment. It rechecks availability. Leaving this flow or reloading resets unsaved calendar choices.
5. Review the dates, spaces and balance. **Confirm booking** is the step that reserves the spaces. Use **Open confirmed booking** for staff tasks, stock and settlement.

## Customers and enquiries

1. Sign in as an owner and open **Customers**. Search by name, phone digits or email before adding a contact.
2. Select **Add customer**, enter a name and phone number, optionally add email, then **Save customer**. The enquiry form opens automatically. Use **Back to list** to keep only the contact. For returning customers choose **New enquiry** from their existing record.
3. Enter the event name, inclusive start and end dates, expected guest count, preferred spaces and source. Select both dates even for a single day. Multiple spaces are preferences for the event. No availability check, reservation or inventory allocation occurs here.
4. Add notes and a next follow-up date, then select **Save enquiry**. The **Enquiries** tab supports search and filtering by status. **View enquiries** on a contact shows only that person's records.
5. Open **Follow-ups** for outstanding calls ordered by date. The count includes overdue and due-today items using India time. Edit the enquiry to change the date, notes or status. Closing clears the follow-up and retains the enquiry. Follow-ups are a work list without automatic notifications.

A matching phone number and case-insensitive name are treated as a duplicate within a business. Phone formatting characters are stripped. Use consistent country codes. Different people can share the same phone number. Current access is owner-only.

## Calendar and availability

1. Open **Calendar → Check availability** to check space options without a customer record. For a reservation, open **Customers → Enquiries → Check availability** on an open enquiry or select that enquiry in Calendar.
2. Review the start and end in India local time. An enquiry for 12–13 April defaults to 12 April at 00:00 through 14 April at 00:00. Change the times for shorter or overnight events. The reservation spans every night in between. The exact end time can be used for another booking.
3. Select one or more active spaces and choose **Check availability**. All selected spaces use the same interval. A conflict identifies the event and its actual times. Adjust the selection or dates and recheck. Checking alone never reserves a space.
4. With an agreed quote, a payment on any positive total and all spaces free, choose **Confirm booking**. The whole set is saved together or none is saved. The enquiry shows Booked and its follow-up is cleared. Pricing templates, payments and inventory allocations are separate from this confirmation.
5. Use the month arrows, date input and space filter to inspect confirmed events. Use Refresh to see other sessions’ changes. Each booking counts once per day even with multiple spaces.
6. **Cancel booking** releases every space on that booking after confirmation. The cancelled record stays in the database. The enquiry returns to its prior status. Re-enter a follow-up if needed. To change dates, check the alternative first. Cancellation and a new confirmation are separate actions.

## Quotations and negotiation

1. Open Customers → Enquiries → Quotations on an open enquiry. Choose Create quotation. The customer and requested dates come from the enquiry.
2. Choose a currency before selecting rates. Preferred spaces are starred. Choose a base rate or one full package per slot. Set the number of rentals manually, including for multi-day events. Add separate custom lines for décor, equipment and furniture. Quantities do not allocate stock.
3. Leave Offered total empty to use the standard sum, or enter the complete customer price. Terms appear on the customer copy. Private notes stay in the owner view. Save the quotation to create revision 1.
4. Choose Negotiate price on the newest revision to copy its original details and rates. Save the counteroffer as another revision. If the scope changes, use New itemised revision to rebuild the lines from the current catalogue. Check each revision before printing, especially after changing dates or customer details.
5. Choose Print / Save PDF on the saved revision. Select the printer or Save as PDF in the browser. No email is sent.
6. After offline agreement, select Mark agreed on the latest revision. This locks pricing for that enquiry. Acceptance does not collect an advance, reserve inventory or confirm any dates. Confirm availability separately through the calendar.

Quote amounts are per currency with two decimal places. No automatic tax calculation, signature or payment receipt is included.

## Recording offline payments

1. Sign in as an owner and open **Customers → Enquiries → Quotations**. Confirm the customer, event, currency and agreed revision. Only an agreed quote can receive payments.
2. Choose **Payments & receipts**. Compare the outstanding balance and existing receipts with your records before entering money. Closed enquiries are read-only.
3. Enter only the amount already collected, the date received (India local date), the method and an optional transaction reference. Do not enter card or bank details. The application records offline transactions. It does not transfer funds.
4. Check the amount and reference, select **Record & issue receipt** and confirm. The first partial payment is an advance. Subsequent entries are instalments until the remaining balance reaches zero. Each receipt retains its original balance and unique ID.
5. Use **Print / Save PDF** on the receipt. **Payment history** lets you reprint old receipts. If a request times out or another operator records money, refresh and reconcile before entering anything again. A fresh manual entry with no reference is a distinct transaction.
6. Use **Check availability** to continue to the booking calendar for an open enquiry. Payment does not reserve spaces. Cancelling a booking does not reverse a payment.

The register has no edit, correction, reversal or refund workflow yet. Avoid entering sample payments in a real account. The receipt is a payment acknowledgement, not a tax invoice.

## Run a booking

1. In Customers, open the enquiry and agree the quotation. Record the actual advance and issue its receipt. A zero total needs no advance.
2. Check the dates and spaces in Calendar, then confirm. Open Bookings and choose View booking.
3. Start preparation. Add tasks with staff names and reserve equipment for the booking dates. Check off tasks and issue or release every reservation before selecting Start event.
4. Select Complete event when the function ends. Count returned, damaged, missing and consumed units together before submitting. The four counts must cover every issued unit. Only returned units go back into usable stock.
5. Record any outstanding payment against the agreed quotation. Review the history and balance, then select Close booking.
6. Calendar cancellation is available before the event starts. Account for issued equipment first. Cancellation releases reservations and leaves the payment history intact. Refunds require separate handling.

## Inventory

1. Check Inventory before adding an item. Existing equipment from Bookings already appears here. Opening quantity includes usable units currently issued.
2. Enter From and Until in IST to check planned availability. The register deducts peak overlapping allocations. Back-to-back events can reuse the same units. On hand instead subtracts all outstanding issues, regardless of scheduled dates.
3. Record incoming units against an existing item with a unique delivery reference. Check Delivery history before retrying an interrupted submission.
4. Open Booking activity to jump to the event for issue and reconciliation. Damaged, missing and consumed units reduce usable stock. Review future shortages after reconciliation.

### Stock controls

1. Open Item settings for each item. Set a category, a whole-unit label, a minimum and optionally an estimated unit cost in INR. Changing the label does not convert quantities. Search also matches categories and units.
2. Low stock lists items whose usable quantity is at or below the minimum. Equipment temporarily issued still counts towards usable stock.
3. Add suppliers and contact details in Suppliers. Select one and enter the actual per-unit purchase price when receiving a delivery. Purchase prices remain separate from the estimated cost.
4. Review damaged and missing counts below each item. After verifying the equipment is usable, record repairs or recovered units against the original event. This restores usable stock without altering the original return or reopening the booking. Consumed items cannot be recovered.
5. Choose Print report to print or save the filtered stock register as PDF. Estimated value uses usable quantity times the current estimated unit cost. Unpriced records are counted separately. A date range affects availability only.

## Staff and preparation

1. Open Staff → Directory. Add a name, job title and optional phone. Use the short ID to distinguish people with similar names. A directory entry alone grants no sign-in access.
2. In Bookings, open a confirmed or preparing booking. Under Preparation tasks, choose an active staff member, enter the work and optionally set a due date. Add one task per checklist item.
3. In Staff → Task board, filter by person and status. Overdue means unfinished work due before today in India. Select Name only for tasks created before V14. Choose an active staff member and select Update assignment to link an open task. The event button opens the booking.
4. Mark tasks complete after checking the work. Reopen a task in the booking before the event begins. Reactivate an inactive assignee first if necessary. Cancelled bookings retain their tasks outside the open queue.
5. Use View tasks in the directory before deactivating a person. Complete or reassign open tasks first. Reactivation keeps the same staff ID and history.

## Employee workspace

1. As owner, open Staff → Directory → Login access on an active record. Choose Create login and confirm. Give the staff ID and single-use code privately to that person. Codes expire after 24 hours. No email is sent.
2. In a separate browser profile on the same local computer, choose Activate staff. Enter the code, set a password of 15–128 characters and sign in with the staff ID. No new trial is created.
3. My tasks shows assigned work for confirmed and preparing events. Reminders update in the visible tab every minute and on focus. Mark complete after checking the work. Owners can reopen tasks from Bookings.
4. Owners can reset or revoke access in the directory. Reset replaces existing credentials immediately. Revoke access works even when tasks remain open.
5. Staff → Performance counts non-cancelled tasks by current assignee, including work checked off by an owner. On-time totals compare completion dates in IST with due dates. Tasks without both dates do not enter the on-time calculation.

## Reports & analytics

1. Sign in as the owner and open Reports. The initial period is the current calendar month in India. Use Last month or select inclusive start and end dates up to 366 days apart counting both endpoints, then select Run report.
2. Check the business and applied dates above the results. Event counts include bookings overlapping the period, once per booking regardless of space count. Cancelled events appear separately. The same multi-day booking can appear in adjacent periods, so run one combined report instead of adding period totals.
3. Collections use the payment date, including advances and payments on subsequently cancelled events. They are gross recorded payments. Agreed event value and still due use the full agreed amount and all payments to date for matching non-cancelled events. Each currency is separate. Outstanding only filters the event register. View booking opens its current record.
4. Occupancy uses booked hours inside the period divided by 24 hours per selected day per space. This is calendar utilization, including nights and holidays. Inventory shows the original reconciliation counts. Staff completion reflects current task status and overdue counts use today in IST.
5. Choose Print / Save PDF to print the displayed report. The report uses existing V15 data and needs no new migration.

### Owner analytics

1. Overview shows month-to-date collections, closed sales, overlapping events and conversion through today in India. Choose Open reports for a date range of up to 366 inclusive days.
2. Compare Collections (payment date) with Closed sales (agreed value of closed events by start date). Bars compare matching calendar dates in the previous year, including partial months. Leap-day endpoints shift to 28 February when necessary. A zero prior total has no percentage change. Currencies remain separate.
3. Enquiry conversion uses the date the enquiry was first recorded in IST. A non-cancelled booking counts once even with multiple spaces or a later event date. Subsequent cancellations can change the result.
4. In Event contribution, select dates containing the start of a closed event. Enter the total direct cost in the quotation currency, including any attributable supplies or labour, then confirm. Stock estimates are not added automatically. Leave unknown costs blank. Zero means a verified zero cost.
5. Contribution is agreed value less direct cost, before overhead. Rankings group the complete space combination and linked package combination separately. Do not add the two rankings together. Manually typed quote lines have no package link.
6. Excel downloads twelve sheets including Profit and loss and Overhead. CSV uses Report, Record, Field and Value columns. Both contain the full period data, including both trend measures. Outstanding only filters the on-screen and printed register.

### Choosing equipment

Open Bookings → View booking → Equipment & supplies on a confirmed or preparing event. Choose Equipment section and Item type. If the item is new, enter the total units owned and choose Add stock item. Then enter the units needed for the event and choose Reserve. The server checks availability for the event dates. Use Existing stock for previously named items. Custom item supports equipment outside the shortlist. Inventory → Add inventory uses the same section list without reserving anything.

## Users & security

1. As owner, open Staff and use Login access for an active employee. Share the login ID and activation code privately. Have the employee activate their login first.
2. Open Users & security. Search for the employee, choose Access role and confirm Save role. Job titles do not grant permissions.
3. Ask the employee to sign in again. Staff can work on their own tasks. Event managers can also complete team tasks. Stock viewers see physical counts and Accounts viewers see this month’s collection totals by method and currency. These two summaries are read-only.
4. Review recent changes in Users & security. Select Staff to remove extra permissions or revoke login access in Staff to block access. Login resets clear additional permissions.
