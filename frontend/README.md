# Aavsar owner workspace

1. Start the restricted backend with the instructions in [owner onboarding](../docs/owner-onboarding.md). Keep it on 127.0.0.1 port 8082.
2. In this directory run `npm ci` with Node 24 and then `npm run dev`.
3. Open http://127.0.0.1:5173 in the same browser as the backend. Sign in using owner credentials if needed. Vite forwards /api requests to Spring Boot, which handles sessions and CSRF.
4. Open **Venues & halls**. Confirm the name and address, then select **Save venue**. Enter a hall name and guest capacity and select **Save hall**. The first forms can reuse a local draft. Saving writes to PostgreSQL. The original browser draft stays on this device.
5. Use **Add venue** for another location or **Add hall** under a venue. Archived halls keep their names and can be restored. Only active halls count toward capacity.
6. Open **Account** to check the email, role and trial dates.

Run `npm run build` for type checking and a production bundle. Deploy behind a same-origin reverse proxy for /api. The Vite development proxy is local only.

With the development server running and Microsoft Edge installed, use `npm test` for the phone and desktop journeys. Browser tests stub authentication and do not write to the database.

## Hall pricing and packages

1. Open **Venues & halls** and choose **Pricing & slots** beside an active hall.
2. Select **Add time slot**. Start with Morning, Evening or Full day. Adjust the name, venue-local times, currency and base rent, then save. An earlier end time means the following day. Equal times are invalid.
3. Select **Add package** under the slot. Enter a name, inclusions and the full rental total in the slot currency. For example, base rent of 25,000 and a package total of 32,000 means the package costs 32,000 altogether. Changing the base rate leaves existing package totals unchanged.
4. Use **Edit slot** or **Edit package** to adjust terms. Currency is fixed after creation. Archive and restore options retain their prices. Archived names and time ranges stay reserved.

Slots are reusable rental options. Full-day options may overlap shorter options. These controls do not reserve dates, prevent conflicting bookings or calculate taxes. Amounts support two decimal places.
