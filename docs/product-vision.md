# Aavsar product vision and operational MVP

ZERNO Technologies develops and administers Aavsar, a multi-tenant SaaS platform for banquet halls and event venues. It replaces paper registers, spreadsheets and scattered records with a shared operational record for each business. Customers can continue to enquire, negotiate and book offline. Venue staff record and manage the work in Aavsar.

## Reference workflow — a two-day event

Use this scenario when designing features and checking how modules work together. It describes the target experience. Some steps still need implementation.

1. A manager records a walk-in customer's enquiry, contact details, dates and follow-up.
2. The manager checks availability across both days and selects the required hall, lawn, room or other function space. A conflict on either day must be visible before confirmation.
3. The manager prepares a printable quotation with the rental package, decoration, furniture, catering equipment and other accessories. Record the negotiated price separately from standard rates.
4. Staff record the advance payment, confirm the booking and reserve the required stock. Prevent conflicting space reservations and over-allocation of inventory.
5. The manager assigns preparation tasks and checklists to staff. Staff issue equipment before the function.
6. Staff reconcile issued quantities against items returned in good condition, damaged, missing or consumed. Keep unresolved quantities visible.
7. Staff collect the final payment, issue receipts and complete the booking. The owner can review the enquiry, quote, agreed price, reservations, stock movements, tasks, payments and balance together for this event.

## Product modules

| Module | Responsibility |
| --- | --- |
| Dashboard | Daily work and business performance |
| Venue & Space Management | Venues, halls, lawns, rooms, other spaces and facilities |
| Calendar & Availability | Multi-day availability and prevention of overlapping bookings for the same space |
| Customers & Enquiries | Customer records, leads and follow-ups |
| Booking Management | Event lifecycle from confirmation through closeout |
| Packages & Quotations | Rates, packages, accessories, negotiated prices and printable quotations |
| Payments | Advances, instalments, receipts and outstanding balances |
| Inventory | Stock, reservations, allocation, issue, returns, damage, losses and consumption |
| Staff Tasks | Preparation, assignments and event checklists |
| Reports | Bookings, collections, occupancy, inventory and performance |
| Users & Security | Staff access, roles, permissions and tenant isolation |

## Business boundaries

Each business is a tenant. It owns its users and staff memberships, venues, spaces, customers, enquiries, bookings, stock, tasks, financial records and reports. No operator may access another business's data. Apply this to reads, writes, searches, exports and printed documents. Check permissions and tenant scope on the server. Test with two independent businesses.

ZERNO Technologies administers the platform separately from business operations. Proposed subdomains such as `royal.aavsar.com` (Akola), `regency.aavsar.com` (Pune) and `grand.aavsar.com` (Mumbai) are illustrative only. Public visibility, discovery and venue websites belong to a separate future initiative. Customer self-service is not required for the operational workflow.

## Implications for the existing implementation

ZERNO will sell hosted access to independent businesses. Develop and test locally first. Before onboarding paying customers, verify isolation with two businesses, rehearse migrations and backup restoration in staging, and configure HTTPS, secrets and monitoring. Treat business subscriptions separately from each venue's event ledger. Keep demonstration records out of customer accounts.


- Extend the existing hall model to cover bookable spaces while preserving saved hall records, capacities, time slots and package prices.
- Rental slots are pricing templates. A full-day rate can coexist with shorter rates. Check actual reservations across dates, including overnight intervals, for each selected space.
- Keep the agreed quotation and payment history linked to the event even when catalogue prices change. Track the platform subscription and 30-day trial separately from customer payments.
- Package descriptions explain inclusions. Inventory reservations require actual stock items, quantities and dates. Connect issue, return and reconciliation records to the same event.
- Use the two-day scenario to verify that the manager can follow one event across modules without re-entering customer information or using a separate spreadsheet.
