import { test, expect } from "@playwright/test";
for (const width of [1366, 390]) {
  test("Expired owner requests renewal at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let requests = 0;
    let published = width !== 390;
    await page.route("**/api/auth/*", (route) => {
      if (route.request().url().endsWith("/csrf"))
        return route.fulfill({ json: { token: "test" } });
      if (route.request().url().endsWith("/renewal")) {
        expect(route.request().postDataJSON()).toEqual({ plan: "annual" });
        requests++;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({
        json: {
          id: "one",
          role_code: "OWNER",
          name: "Rose Hall",
          subscription_status: "Expired",
          current_plan: {
            name: "Silver",
            id: "s",
            months: 1,
            inr: 1999,
            spaces: 2,
            staff: 5,
          },
          space_count: 2,
          staff_count: 2,
          renewals: [
            {
              number: "RH-01122026-0001",
              at: "2026-12-01T00:00:00Z",
              until: "2027-02-24T00:00:00+05:30",
            },
          ],
          plans: published
            ? [
                { id: "annual", name: "Venue", months: 12, inr: 9999 },
                { id: "small", name: "Small", months: 1, inr: 999, spaces: 1, staff: 1 },
              ]
            : [],
          renewal_requested_at: requests || width === 390 ? "2027-01-01" : null,
          requested_plan: requests
            ? { id: "annual", name: "Venue", months: 12, inr: 9999 }
            : null,
        },
      });
    });
    await page.goto("/");
    await expect(page.getByText("Expired")).toBeVisible();
    await expect(page.getByText("2 / 5")).toBeVisible();
    await page.getByText(/Subscription history/).click();
    await expect(page.getByText("RH-01122026-0001")).toBeVisible();
    await expect(page.getByText(/Paid through 23 Feb 2027/)).toBeVisible();
    if (!published) {
      await expect(
        page.getByText(/ZERNO has no published plans/),
      ).toBeVisible();
      published = true;
      await page.getByRole("button", { name: "Refresh plans" }).click();
      await expect(page.getByLabel("Renewal plan")).toBeVisible();
    }
    await expect(page.getByText("Bookings", { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole("button", {
        name: width === 390 ? "Attach plan to request" : "Request renewal",
      }),
    ).toBeDisabled();
    await page.getByLabel("Renewal plan").selectOption("small");
    await expect(page.getByText(/archive at least 2 first/)).toBeVisible();
    await expect(page.getByText(/deactivate at least 2 first/)).toBeVisible();
    await page.getByLabel("Renewal plan").selectOption("annual");
    await expect(page.getByText(/existing (spaces|staff) stay active/)).toHaveCount(0);
    await page
      .getByRole("button", {
        name: width === 390 ? "Attach plan to request" : "Request renewal",
      })
      .click();
    await expect(page.getByText(/Awaiting review/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Awaiting review/)).toBeVisible();
    await expect(page.getByText(/Requested plan · Venue/)).toBeVisible();
    expect(requests).toBe(1);
  });
  test("owner journey at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let logged = false;
    const info = {
      business: "Royal Palace Banquet",
      customer: "Sample Customer",
      phone: "1234567890",
      email: "",
      event_name: "Wedding",
      start_date: "2027-04-12",
      end_date: "2027-04-13",
      guests: 250,
      status: "New",
    };
    const history: Record<string, unknown>[] = [];
    await page.route("**/api/quotes/**", (route) => {
      const req = route.request();
      if (req.method() === "GET")
        return route.fulfill({
          json: {
            event: info,
            catalogue: [
              {
                description: "Reception",
                product: "p",
                slot: "s",
                rate: 32000,
                currency: "INR",
              },
            ],
            history,
          },
        });
      if (req.url().endsWith("/accept")) history[0].accepted_at = "2027-03-01";
      else {
        const b = req.postDataJSON();
        history.unshift({
          id: "quote-test-" + (history.length + 1),
          revision: history.length + 1,
          issued_at: "2027-02-01",
          currency: "INR",
          standard_total: 64000,
          offered_total: Number(b.total),
          terms: b.terms,
          internal_note: b.note,
          snapshot: b.items.length
            ? { event: info, items: b.items }
            : history[0].snapshot,
        });
      }
      return route.fulfill({ status: 204 });
    });
    const receipts: Record<string, unknown>[] = [];
    let paid = 0;
    await page.route("**/api/payments/**", (route) => {
      const request = route.request();
      if (request.method() === "GET")
        return route.fulfill({
          json: { paid, balance: 60000 - paid, receipts },
        });
      const body = request.postDataJSON();
      const receipt_id = "test-" + body.requestId;
      paid += Number(body.amount);
      receipts.unshift({
        receipt_id,
        sequence_no: receipts.length + 1,
        amount: Number(body.amount),
        balance_after: 60000 - paid,
        method: body.method,
        reference: body.reference,
        received_on: body.receivedOn,
        recorded_at: "2027-03-01",
      });
      return route.fulfill({ json: { receipt_id } });
    });
    let booked = false;
    const slot = {
      id: "r",
      enquiry_id: "e",
      customer: "Sample Customer",
      event_name: "Wedding",
      guests: 250,
      hall_id: "2",
      starts: "2027-04-12T00:00",
      ends: "2027-04-14T00:00",
    };
    await page.route("**/api/calendar**", (route) => {
      const url = route.request().url();
      if (
        url.endsWith("/check") &&
        route.request().postDataJSON().start.endsWith("T08:00")
      )
        return route.fulfill({
          json: [{ ...slot, event_name: "Other event" }],
        });
      if (url.includes("/confirm/")) {
        booked = true;
        return route.fulfill({ status: 201, json: { id: "r" } });
      }
      if (url.includes("/cancel")) {
        booked = false;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: booked ? [slot] : [] });
    });
    const contacts = {
      customers: [] as object[],
      enquiries: [] as object[],
      spaces: [] as object[],
    };
    await page.route("**/api/contacts**", (route) => {
      const req = route.request();
      if (req.method() === "GET") return route.fulfill({ json: contacts });
      const body = req.postDataJSON();
      if (req.url().endsWith("/customers"))
        contacts.customers = [{ id: "c", ...body }];
      else {
        contacts.enquiries = [
          {
            ...body,
            id: "e",
            customer_id: body.customerId,
            event_name: body.event,
            start_date: body.start,
            end_date: body.end,
            follow_up: body.followUp,
          },
        ];
        contacts.spaces = body.spaces.map((id: string) => ({
          hall_id: id,
          enquiry_id: "e",
        }));
      }
      return route.fulfill({ status: 201, json: { id: "c" } });
    });
    let venues: { id: string; name: string; address: string }[] = [];
    let halls: {
      id: string;
      venue_id: string;
      name: string;
      capacity: number;
      active: boolean;
    }[] = [];
    await page.addInitScript(() =>
      localStorage.setItem(
        "aavsar.venue.v1.test",
        JSON.stringify({
          address: "Park Road",
          hall: "Rose Room",
          capacity: "300",
        }),
      ),
    );
    const slots: Record<string, unknown>[] = [];
    const packages: Record<string, unknown>[] = [];
    await page.route("**/api/venues**", (route) => {
      const req = route.request();
      if (req.url().endsWith("/pricing"))
        return route.fulfill({ json: { slots, packages } });
      if (req.url().includes("/slots")) {
        const input = req.postDataJSON();
        const rows = req.url().includes("/packages") ? packages : slots;
        if (req.method() === "POST")
          rows.push({ ...input, id: "3", slot_id: "3" });
        else Object.assign(rows[0], input);
        return route.fulfill({ status: 204 });
      }
      if (req.method() === "GET")
        return route.fulfill({ json: { venues, halls } });
      const input = req.postDataJSON();
      if (input.spaceType) input.space_type = input.spaceType;
      if (req.method() === "POST") {
        if (req.url().endsWith("/halls"))
          halls.push({ ...input, venue_id: "1", id: "2", active: true });
        else venues.push({ ...input, id: "1" });
        return route.fulfill({
          status: 201,
          json: { id: halls.length ? "2" : "1" },
        });
      }
      Object.assign(halls[0], input);
      return route.fulfill({ status: 204 });
    });
    await page.route("**/api/auth/*", (route) => {
      const action = route.request().url().split("/").pop();
      if (action === "sessions") return route.fulfill({ json: { devices: [], history: [] } });
      if (action === "csrf") return route.fulfill({ json: { token: "test" } });
      if (action === "me")
        return logged
          ? route.fulfill({
              json: {
                id: "test",
                name: "Royal Palace Banquet",
                email: "owner@example.test",
                role_code: "OWNER",
                subscription_status: "Trial",
                trial_active: true,
                trial_started_at: new Date().toISOString(),
                trial_ends_at: new Date(
                  Date.now() + 30 * 86400000,
                ).toISOString(),
              },
            })
          : route.fulfill({ status: 401 });
      logged = action === "login";
      return route.fulfill({ status: 204 });
    });
    await page.route("**/api/bookings/reports?*summary=true", (route) =>
      route.fulfill({
        json: {
          bookings: 2,
          conversion: [{ source: "Phone", enquiries: 4, converted: 3 }],
          trend: [
            {
              currency: "INR",
              month: "2027-04",
              collected: 20000,
              previous: 10000,
              sales: 60000,
              previous_sales: 40000,
            },
          ],
        },
      }),
    );
    await page.goto("/");
    await page.getByLabel("Owner email").fill("owner@example.test");
    const password = page.getByLabel("Password", { exact: true });
    await password.fill("sample-only-owner-password");
    await page.getByRole("button", { name: "Show password", exact: true }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password", exact: true }).click();
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Royal Palace Banquet")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "node_modules/overview-" + width + ".png",
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await expect(page.getByText(/2 bookings · 3 of 4 converted/)).toBeVisible();
    await page.getByText("Set up venue").click();
    await expect(page.getByLabel("Venue address")).toHaveValue("Park Road");
    await page.getByText("Save venue").click();
    await expect(page.getByLabel("Space name")).toHaveValue("Rose Room");
    await page.getByLabel("Space type").selectOption("LAWN");
    await page.getByLabel("Parking").check();
    await page.getByLabel("Stage", { exact: true }).check();
    await page.getByText("Save space").click();
    await expect(page.getByText("300 guests", { exact: true })).toBeVisible();
    await expect(page.locator(".hall small")).toHaveText("Lawn");
    await page.getByLabel("Minimum guests").fill("301");
    await expect(page.locator(".hall")).toHaveCount(0);
    await page.getByLabel("Minimum guests").fill("250");
    await page
      .getByRole("combobox", { name: "Facility" })
      .selectOption("PARKING");
    await expect(page.locator(".hall")).toHaveCount(1);
    await page.getByLabel("Space type").selectOption("TERRACE");
    await expect(page.locator(".hall")).toHaveCount(0);
    await page.getByText("Clear filters").click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByLabel("Parking")).toBeChecked();
    await expect(page.getByLabel("Space type")).toHaveValue("LAWN");
    await page.getByLabel("Guest capacity").fill("400");
    await page.getByText("Save space").click();
    await page.getByRole("button", { name: "Archive" }).click();
    await expect(page.getByText("Archived")).toBeVisible();
    await page.getByRole("button", { name: "Restore" }).click();
    await expect(page.getByText("1 active · 400 guests")).toBeVisible();
    await page.getByText("Pricing & slots").click();
    await page.getByText("Add time slot").click();
    await page.getByText("Evening", { exact: true }).click();
    await page.getByLabel("End time").fill("01:00");
    await page.getByLabel("Base rent").fill("25000.50");
    await page.getByText("Save slot").click();
    await expect(page.getByText(/17:00.*01:00.*next day/)).toBeVisible();
    await page.getByText("Add package").click();
    await page.getByLabel("Package name").fill("Reception");
    await page.getByLabel("What’s included").fill("Lighting and stage");
    await page.getByLabel("Package total").fill("32000");
    await page.getByText("Save package").click();
    await expect(page.getByText(/32,000.00 total/)).toBeVisible();
    await page.getByText("Archive slot").click();
    await page.getByText("Restore slot").click();
    await expect(page.getByText("Reception")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.reload();
    await expect(page.getByText("400", { exact: true })).toBeVisible();
    await page.getByText("New booking", { exact: true }).click();
    await expect(page.getByText("Start with a customer enquiry")).toBeVisible();
    await page
      .getByRole("button", { name: "Add customer", exact: true })
      .click();
    await page.getByLabel("Customer name").fill("Sample Customer");
    await page.getByLabel("Phone number").fill("1234567890");
    await page.getByText("Save customer").click();
    await page.getByLabel("Event name").fill("Wedding");
    await page.getByLabel("Start date").fill("2027-04-12");
    await page.getByLabel("End date").fill("2027-04-13");
    await page.getByLabel("Expected guests").fill("250");
    await page.getByLabel(/Rose Room/).check();
    await page.getByLabel("Next follow-up").fill("2027-03-01");
    await page.getByText("Save enquiry").click();
    await page.getByRole("button", { name: /Follow-ups/ }).click();
    await expect(page.getByText("Wedding")).toBeVisible();
    await expect(page.getByText(/Rose Room/)).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Quotations", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Check availability", exact: true })
      .click();
    await expect(page.getByText("Open quotations")).toBeVisible();
    await expect(page.getByText("Confirm booking")).toHaveCount(0);
    await page.getByLabel("Start date and time").fill("2027-04-12T08:00");
    await page
      .getByRole("button", { name: "Check availability", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("overlap");
    await expect(page.getByText("Confirm booking")).toHaveCount(0);
    await page.getByLabel("Start date and time").fill("2027-04-12T09:00");
    await page
      .getByRole("button", { name: "Check availability", exact: true })
      .click();
    await page.getByText("Open quotations").click();
    await page.getByText("Create quotation").click();
    await page.getByLabel("Rate or package").selectOption("p");
    await page.getByLabel("Quantity").fill("2");
    await expect(page.locator(".quoteTotal")).toContainText("64,000.00");
    await page.getByText("Save quotation").click();
    await page.getByText("Negotiate price").click();
    await page.getByLabel("Offered total").fill("60000");
    await page.getByLabel("Private negotiation note").fill("Internal only");
    await page.getByText("Save revision").click();
    await expect(page.locator(".quoteSheet")).toContainText("60,000.00");
    await page.emulateMedia({ media: "print" });
    await expect(page.getByText(/Internal only/)).toBeHidden();
    await expect(page.locator(".quoteSheet")).toBeVisible();
    await page.emulateMedia({ media: "screen" });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Mark agreed").click();
    await expect(page.locator(".quoteSheet")).toContainText("Agreed total");
    await page.getByText("Back to booking review").click();
    await expect(page.getByText("Confirm booking")).toHaveCount(0);
    await page.getByText("Record advance", { exact: true }).click();
    await page.getByLabel("Amount received").fill("20000");
    await page.getByLabel("Payment method").selectOption("UPI");
    await page.getByLabel("Transaction reference").fill("DEMO-001");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Record & issue receipt").click();
    await expect(page.locator(".quoteSheet")).toContainText("40,000.00");
    await page.emulateMedia({ media: "print" });
    await expect(page.locator(".quoteSheet")).toBeVisible();
    await expect(page.getByText("Internal only")).toHaveCount(0);
    await page.emulateMedia({ media: "screen" });
    if (width === 1366) {
      await page.getByRole("button", { name: "Payment history" }).click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await page.getByLabel("Amount received").fill("40000");
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByText("Record & issue receipt").click();
      await expect(page.locator(".quoteSheet")).toContainText("Final payment");
      await page.getByRole("button", { name: "Payment history" }).click();
      await expect(page.getByText("Paid in full")).toBeVisible();
      await page.getByText("View receipt #1").click();
      await expect(page.locator(".quoteSheet")).toContainText("40,000.00");
    }
    await page.getByText("Review booking", { exact: true }).click();
    await expect(page.getByLabel("Start date and time")).toHaveValue(
      "2027-04-12T09:00",
    );
    await expect(page.getByLabel("End date and time")).toHaveValue(
      "2027-04-14T00:00",
    );
    await expect(page.getByText("Ready to confirm")).toBeVisible();
    if (width === 390)
      await expect(page.locator(".review")).toContainText(
        "Balance INR 40,000.00",
      );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByText("Confirm booking").click();
    await expect(page.getByText("Open confirmed booking")).toBeVisible();
    await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /13 Apr 2027, 1 booking/ }).click();
    await expect(page.getByText("Wedding", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /14 Apr 2027, 0 bookings/ }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.screenshot({
      path: "node_modules/calendar-" + width + ".png",
      fullPage: true,
    });
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Cancel booking").click();
    await expect(page.getByText(/No confirmed bookings/)).toBeVisible();
    const event = {
      ...slot,
      stage: "Confirmed",
      phone: "1234567890",
      agreed: 60000,
      paid: 60000,
      spaces: "Rose Room",
      currency: "INR",
    };
    const tasks: {
      id: string;
      booking_id: string;
      done: boolean;
      title: string;
      assignee: string;
    }[] = [];
    const chair = {
      name: "Chair",
      id: "c",
      quantity: 12,
      category: "Furniture",
      unit: "piece",
      minimum: 15,
      unit_cost: 250,
    };
    const staff: {
      id: string;
      name: string;
      job: string;
      phone: string;
      active: boolean;
    }[] = [];
    const additions: object[] = [];
    await page.route("**/api/bookings**", (route) => {
      if (route.request().url().endsWith("/items"))
        additions.push({ ...route.request().postDataJSON(), id: "table" });
      if (route.request().url().endsWith("/receipts"))
        return route.fulfill({ json: [] });
      if (route.request().url().endsWith("/receive"))
        chair.quantity += route.request().postDataJSON().quantity;
      const req = route.request();
      if (req.method() === "GET")
        return route.fulfill({
          json: {
            bookings: [event],
            staff,
            tasks,
            history: [],
            items: [chair, ...additions],
            stock: [],
          },
        });
      if (req.url().endsWith("/stage")) event.stage = req.postDataJSON().stage;
      if (req.url().endsWith("/staff"))
        staff.push({ ...req.postDataJSON(), id: "a1", active: true });
      if (req.url().endsWith("/tasks"))
        tasks.push({
          ...req.postDataJSON(),
          id: "task",
          staff_id: "a1",
          assignee: "Anita",
          due_on: req.postDataJSON().dueOn,
          booking_id: "r",
          done: false,
        });
      if (req.method() === "PUT") tasks[0].done = true;
      return route.fulfill({ status: 200 });
    });
    await page.getByRole("navigation").getByText("Staff").click();
    await page.getByLabel("Staff name").fill("Anita");
    await page.getByLabel("Job title").fill("Coordinator");
    await page.getByText("Add staff", { exact: true }).click();
    await expect(page.getByText("Anita", { exact: true })).toBeVisible();
    await page.getByRole("navigation").getByText("Bookings").click();
    await page.getByText("View booking").click();
    const section = page.getByLabel("Equipment section");
    const itemType = page.getByLabel("Item type");
    await expect(section.locator("option")).toHaveCount(17);
    await section.selectOption("Tables");
    await expect(itemType.locator("option")).toHaveText([
      "Select type",
      "Regular table",
      "Round table",
      "Square table",
      "Folding table",
      "Cake-cutting table",
    ]);
    await itemType.selectOption("Round table");
    await section.selectOption("Consumables");
    await expect(itemType).toHaveValue("");
    await section.selectOption("Tables");
    await itemType.selectOption("Round table");
    await page.getByLabel("Opening quantity").fill("25");
    await page.getByText("Add stock item", { exact: true }).click();
    await expect(page.getByLabel("Reserve quantity")).toBeVisible();
    expect(additions[0]).toMatchObject({
      category: "Tables",
      name: "Round table",
      quantity: 25,
    });
    await section.selectOption("existing");
    await itemType.selectOption("c");
    await expect(page.getByText(/Chair · 12 in business stock/)).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);

    await page.getByLabel("Task", { exact: true }).fill("Prepare stage");
    await page.getByLabel("Assigned to").selectOption("a1");
    await page.getByLabel("Due date (optional)").fill("2027-04-14");
    await page.getByText("Add task").click();
    await expect(page.getByText(/Prepare stage/)).toBeVisible();
    await page.getByText("Manage staff & assignments").click();
    await expect(page.getByText("Deactivate", { exact: true })).toBeDisabled();
    await page.getByText("Task board", { exact: true }).click();
    await expect(page.getByText(/Anita · Due 2027-04-14/)).toBeVisible();
    await page.getByRole("button", { name: /→/ }).last().click();
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Start preparation").click();
    await expect(page.getByText("Start event")).toBeDisabled();
    const task = page.getByRole("checkbox", { name: /Prepare stage/ });
    page.once("dialog", (d) => d.accept());
    await task.click();
    await expect(task).toBeChecked();
    for (const text of ["Start event", "Complete event", "Close booking"]) {
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByText(text, { exact: true }).click();
    }
    await expect(page.getByText("Closed", { exact: true })).toBeVisible();
    const events = [
      ["09", "12"],
      ["11", "13"],
      ["13", "16"],
    ].map(([a, b], index) => ({
      ...event,
      id: String(index),
      stage: "Confirmed",
      starts: "2027-04-14T" + a + ":00",
      ends: "2027-04-14T" + b + ":00",
    }));
    await page.route("**/api/bookings", (route) =>
      route.fulfill({
        json: {
          bookings: events,
          items: [chair],
          tasks: [],
          history: [],
          stock: events.map((b, index) => ({
            booking_id: b.id,
            item_id: "c",
            quantity: [4, 3, 6][index],
          })),
        },
      }),
    );
    await page.getByRole("navigation").getByText("Inventory").click();
    await page.getByLabel("From", { exact: true }).fill("2027-04-14T09:00");
    await page.getByLabel("Until", { exact: true }).fill("2027-04-14T16:00");
    await expect(
      page.getByText("Available for entire period 5", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("On hand 12")).toBeVisible();
    await expect(page.getByText("Low stock", { exact: true })).toBeVisible();
    await expect(page.getByText("₹3,000.00", { exact: true })).toBeVisible();
    await page.emulateMedia({ media: "print" });
    await expect(page.getByText("On hand 12")).toBeVisible();
    await expect(page.getByText("Receive stock", { exact: true })).toBeHidden();
    await page.emulateMedia({ media: "screen" });
    await page.getByLabel("Delivery reference").fill("INV-42");
    await page.getByLabel("Units received").fill("5");
    await page.getByText("Receive stock", { exact: true }).click();
    await expect(page.getByText("On hand 17")).toBeVisible();
    await expect(page.getByText("Low stock", { exact: true })).toBeHidden();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("navigation").getByText("Customers").click();
    await page.getByRole("button", { name: /Follow-ups/ }).click();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByText("Edit enquiry").click();
    await page.getByRole("combobox", { name: "Status" }).selectOption("Closed");
    await page.getByText("Save enquiry").click();
    await expect(page.locator(".record strong").first()).toHaveText("Closed");
    await page.route("**/api/bookings/reports?**", (route) =>
      route.fulfill({
        json: {
          days: 1,
          trend: [
            {
              currency: "INR",
              month: "2027-04",
              collected: 20000,
              previous: 10000,
              sales: 60000,
              previous_sales: 40000,
            },
          ],
          conversion: [{ source: "Phone", enquiries: 4, converted: 3 }],
          costs: [
            {
              id: "example",
              event_date: "2027-04-13",
              event_name: "=demo",
              spaces: "Garden",
              packages: "Reception",
              currency: "INR",
              sales: 60000,
              direct_cost: 30000,
              cost_revision: 1,
              contribution: 30000,
            },
          ],
          events: [
            {
              id: "r",
              stage: "Confirmed",
              event_name: "Wedding",
              spaces: "Rose Room",
              starts: "2027-04-13 00:00",
              ends: "2027-04-13 12:00",
              guests: 250,
              currency: "INR",
              agreed: 60000,
              balance: 40000,
            },
          ],
          totals: [
            {
              currency: "INR",
              collected: 20000,
              agreed: 60000,
              balance: 40000,
            },
          ],
          collections: [
            { method: "UPI", receipts: 1, amount: 20000, currency: "INR" },
          ],
          spaces: [
            { venue: "Royal", name: "Rose Room", hours: 12, active: true },
          ],
          inventory: [
            {
              name: "Chair",
              unit: "piece",
              allocated: 12,
              out: 12,
              returned: 0,
              damaged: 0,
              missing: 0,
              consumed: 0,
            },
          ],
          team: [
            {
              person: "Anita",
              code: "a1",
              assigned: 3,
              completed: 1,
              overdue: 0,
            },
          ],
        },
      }),
    );
    await page.getByRole("navigation").getByText("Reports").click();
    await page.getByLabel("Start date", { exact: true }).fill("2027-04-13");
    await page.getByLabel("End date", { exact: true }).fill("2027-04-12");
    await expect(page.getByText("Run report")).toBeDisabled();
    await page.getByLabel("End date", { exact: true }).fill("2027-04-13");
    await page.getByText("Run report").click();
    await expect(page.getByText("50.0%", { exact: true })).toBeVisible();
    await expect(page.getByText(/100.0% year over year/)).toBeVisible();
    await page.getByText("Closed sales", { exact: true }).click();
    await expect(page.getByText(/50.0% year over year/)).toBeVisible();
    await expect(
      page.getByText("3 of 4 converted (75.0%)").first(),
    ).toBeVisible();
    for (const format of ["Excel", "CSV"]) {
      const download = page.waitForEvent("download");
      await page.getByRole("button", { name: format, exact: true }).click();
      const file = await download;
      expect(file.suggestedFilename()).toContain("2027-04-13");
      await file.saveAs(
        "node_modules/analytics-" +
          width +
          (format === "Excel" ? ".xlsx" : ".csv"),
      );
    }
    await expect(page.getByText("33.3%", { exact: true })).toBeVisible();
    await page.getByText("Outstanding only").click();
    await expect(page.getByText("Due INR 40,000.00")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.emulateMedia({ media: "print" });
    await expect(page.getByText("Run report")).toBeHidden();
    await expect(page.getByText("Due INR 40,000.00")).toBeVisible();
    await page.emulateMedia({ media: "screen" });
    let custom: any[] = [];
    await page.route("**/api/bookings/roles", (r) => {
      custom = [{ ...r.request().postDataJSON(), code: "custom1" }];
      return r.fulfill({ status: 200 });
    });
    let lines: any[] = [];
    await page.route("**/api/bookings/expenses", (r) =>
      r.fulfill({
        json: [
          {
            id: "e1",
            customer: "Sample guest",
            event_name: "Reception",
            event_date: "2027-04-12",
            sales: 90000,
            direct_cost: 30000,
            cost_revision: 1,
            currency: "INR",
            itemised: false,
          },
        ],
      }),
    );
    await page.route("**/api/bookings/e1/expenses", (r) => {
      if (r.request().method() === "PUT") {
        const body = r.request().postDataJSON();
        expect(body.revision).toBe(1);
        lines = body.lines.map((l: any) => ({
          ...l,
          revision: 2,
          previous_total: 30000,
          recorded_at: "2027-04-12T10:30:00Z",
          recorded_by: "owner1",
        }));
      }
      return r.fulfill({ json: lines });
    });
    await page
      .getByRole("navigation")
      .getByText("Expenses", { exact: true })
      .click();
    let overhead: any = null;
    await page.route("**/api/bookings/operating**", (r) => {
      const req = r.request();
      if (req.method() === "POST") {
        overhead = req.postDataJSON();
        return r.fulfill({ status: 200 });
      }
      if (req.method() === "PUT") {
        overhead.stop = "2027-04-01";
        return r.fulfill({ status: 200 });
      }
      const active = overhead && !overhead.stop;
      return r.fulfill({
        json: {
          rows: active ? [{ ...overhead, date: overhead.first }] : [],
          register: overhead ? [overhead] : [],
          statements: [
            {
              currency: "INR",
              sales: 90000,
              direct: 30000,
              missing: 0,
              overhead: active ? 15000 : 0,
              contribution: 60000,
              profit: active ? 45000 : 60000,
            },
          ],
          categories: active ? { INR: { Rent: 15000 } } : {},
        },
      });
    });
    await page
      .getByRole("button", { name: "Operating expenses", exact: true })
      .click();
    await page.getByLabel("Description", { exact: true }).fill("Venue rent");
    await page.getByLabel("Amount per occurrence").fill("15000");
    await page
      .getByRole("combobox", { name: "Repeat" })
      .selectOption("Monthly");
    await page.getByLabel("First expense date").fill("2027-04-01");
    page.once("dialog", (d) => d.accept());
    await page.getByText("Save operating expense").click();
    await expect(page.locator(".profit .result")).toContainText("45,000.00");
    expect(overhead.frequency).toBe("Monthly");
    expect(overhead.last).toBeNull();
    await page.getByText(/Expense register & recurring/).click();
    await page.getByLabel("First date to exclude").fill("2027-04-01");
    page.once("dialog", (d) => d.accept());
    await page.getByText("Stop schedule").click();
    await expect(page.locator(".profit .result")).toContainText("60,000.00");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page
      .getByRole("button", { name: "Event expenses", exact: true })
      .click();
    await page.getByText("Itemise expenses").click();
    await page.getByLabel("Amount (INR)").fill("10000");
    await page.getByText("+ Add expense").click();
    await page
      .getByRole("combobox", { name: "Category for expense 2" })
      .selectOption("Utilities");
    await page.getByLabel("Amount (INR)").last().fill("20000");
    await expect(
      page.getByText(/Contribution before overhead.*60,000/),
    ).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page.getByText("Save expenses").click();
    await expect(page.getByText(/Expenses saved/)).toBeVisible();
    await page.getByText("Expense history").click();
    await expect(page.getByText(/Revision 2.*30,000/)).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    let teamRole = "STAFF",
      ended = false;
    await page.route("**/api/bookings/staff/a1/sign-out", (r) => {
      ended = r.request().method() === "POST";
      return r.fulfill({ status: 200 });
    });
    await page.route("**/api/bookings/security", (route) =>
      route.fulfill({
        json: {
          members: [
            {
              id: "a1",
              name: "Anita",
              job: "Coordinator",
              login_id: "s-a1",
              active: true,
              access_state: "Active",
              role: teamRole,
            },
          ],
          history: [],
          custom,
          activity: ended
            ? [
                {
                  name: "Anita",
                  staff_id: "a1",
                  actor: "owner1",
                  happened_at: "2026-12-26T01:00:00Z",
                },
              ]
            : [],
        },
      }),
    );
    await page.route("**/api/bookings/staff/a1/role", (route) => {
      teamRole = route.request().postDataJSON().role;
      return route.fulfill({ status: 200 });
    });
    await page.getByRole("navigation").getByText("Users & security").click();
    await page.getByText("Create custom role").click();
    await page.getByLabel("Role name").fill("Floor lead");
    await page.getByLabel("View stock counts").check();
    await page.getByLabel("View and complete team tasks").check();
    await page.getByRole("button", { name: "Create role" }).click();
    await expect(page.getByText(/Role created/)).toBeVisible();
    expect(custom[0].collections).toBe(false);
    await page.getByLabel("Access role").selectOption("custom1");
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Save role" }).click();
    await expect(page.getByText("Current role · Floor lead")).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page.getByText("Sign out all devices").click();
    await page.route("**/api/bookings/roles/custom1", (r) => {
      custom[0] = { ...custom[0], ...r.request().postDataJSON(), revision: 2 };
      return r.fulfill({ status: 200 });
    });
    await page.getByText("Edit Floor lead", { exact: false }).click();
    await page
      .locator(".permissionEditor")
      .getByLabel("View active bookings and spaces")
      .check();
    await page
      .locator(".permissionEditor")
      .getByLabel("View stock counts")
      .uncheck();
    page.once("dialog", (d) => d.accept());
    await page.getByText("Save permissions").click();
    await expect(page.getByText(/Permissions saved/)).toBeVisible();
    expect(custom[0].stock).toBe(false);
    await page.getByText("Compare role permissions").click();
    await expect(
      page.getByRole("row", { name: /Floor lead/ }).getByRole("cell"),
    ).toHaveText(["Yes", "No", "No", "Yes", "No", "No"]);
    await page.getByText("Employee sign-in activity").click();
    await expect(page.getByText("Signed out by owner #owner1")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page.getByText("owner@example.test")).toBeVisible();
    await page.getByText("Sign out").last().click();
    await expect(page.getByText("Welcome back")).toBeVisible();
  });
}
for (const width of [390, 1366]) {
  test("employee workspace " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let done = false;
    await page.route("**/api/auth/me", (r) =>
      r.fulfill({
        json: {
          id: "person",
          name: "Anita",
          business_name: "Royal",
          role_code: "STAFF",
          tasks: [
            {
              id: "task",
              event: "Wedding",
              title: "Prepare stage",
              starts: "2027-01-01 10:00",
              ends: "2027-01-02 17:00",
              due: "2020-01-01",
              done,
            },
          ],
        },
      }),
    );
    await page.route("**/api/auth/csrf", (r) =>
      r.fulfill({ json: { token: "test" } }),
    );
    await page.route("**/api/employee/tasks/task", (r) => {
      done = true;
      return r.fulfill({ status: 200 });
    });
    await page.goto("/");
    await expect(page.getByText(/1 overdue/)).toBeVisible();
    await expect(page.getByText("Inventory", { exact: true })).toHaveCount(0);
    page.once("dialog", (d) => d.dismiss());
    await page.getByText("Mark complete").click();
    expect(done).toBe(false);
    page.once("dialog", (d) => d.accept());
    await page.getByText("Mark complete").click();
    await expect(page.getByText("Task completed.")).toBeVisible();
    await page.getByText("Done", { exact: true }).click();
    await expect(page.getByText("Prepare stage")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  });
}
for (const role of ["EVENT_MANAGER", "STOCK_VIEWER", "ACCOUNTS_VIEWER"]) {
  test("limited view " + role, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 850 });
    await page.route("**/api/auth/me", (r) =>
      r.fulfill({
        json: {
          id: "p",
          name: "Anita",
          business_name: "Royal",
          role_code: role,
          tasks: [],
          stock:
            role === "STOCK_VIEWER"
              ? [{ name: "Chair", unit: "piece", usable: 20, issued: 4 }]
              : null,
          collections:
            role === "ACCOUNTS_VIEWER"
              ? [{ method: "Cash", amount: 250, currency: "INR", receipts: 1 }]
              : null,
        },
      }),
    );
    await page.goto("/");
    await expect(
      page.getByText(
        role === "EVENT_MANAGER"
          ? "Team tasks"
          : role === "STOCK_VIEWER"
            ? "Stock overview"
            : "Collections this month",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(page.getByRole("navigation")).toHaveCount(0);
  });
}
for (const schedule of [true, false]) {
  test(
    schedule ? "Booking schedule only" : "Quote totals only",
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.route("**/api/auth/me", (r) =>
        r.fulfill({
          json: {
            id: "s",
            name: "Employee",
            business_name: "Venue",
            role_code: "custom",
            role_name: "Coordinator",
            tasks: [],
            bookings: schedule
              ? [
                  {
                    id: "b",
                    event_name: "Reception",
                    stage: "Preparing",
                    guests: 250,
                    starts: "2027-04-12 09:00",
                    ends: "2027-04-14 01:00",
                    spaces: "Hall, Lawn",
                  },
                ]
              : null,
            quotations: schedule
              ? null
              : [
                  {
                    id: "q",
                    event_name: "Reception",
                    revision: 2,
                    issued: "2027-01-01 10:00",
                    currency: "INR",
                    offered_total: 25000,
                    accepted: true,
                  },
                ],
          },
        }),
      );
      await page.goto("/");
      await expect(
        page.getByText(schedule ? /Hall, Lawn/ : /INR 25,000.00/),
      ).toBeVisible();
      await expect(
        page.getByText(schedule ? /Quotation totals/ : /Active bookings · 1/),
      ).toHaveCount(0);
      await expect(page.getByText("Collections this month")).toHaveCount(0);
    },
  );
}
test("Stage manager confirms each step and sees preparation blockers", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let stage = "Confirmed",
    blocked = false;
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "s",
        name: "Manager",
        role_code: "custom",
        role_name: "Manager",
        business_name: "Venue",
        tasks: [],
        manage_stages: true,
        bookings:
          stage === "Completed"
            ? []
            : [
                {
                  id: "b",
                  event_name: "Reception",
                  spaces: "Hall and lawn",
                  starts: "2027-04-12 09:00",
                  ends: "2027-04-14 01:00",
                  guests: 250,
                  stage,
                  blocked,
                },
              ],
      },
    }),
  );
  await page.route("**/api/auth/csrf", (r) =>
    r.fulfill({ json: { token: "test" } }),
  );
  await page.route("**/api/employee/bookings/b/stage", (r) => {
    stage = r.request().postDataJSON().stage;
    blocked = stage === "Preparing";
    return r.fulfill({ status: 200 });
  });
  await page.goto("/");
  page.once("dialog", (d) => d.dismiss());
  await page.getByText("Start preparation", { exact: true }).click();
  expect(stage).toBe("Confirmed");
  page.once("dialog", (d) => d.accept());
  await page.getByText("Start preparation", { exact: true }).click();
  await expect(page.getByText("Start event", { exact: true })).toBeDisabled();
  blocked = false;
  await page.reload();
  for (const name of ["Start event", "Complete event"]) {
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name, exact: true }).click();
  }
  await expect(page.getByText("No active bookings.")).toBeVisible();
  expect(stage).toBe("Completed");
});
