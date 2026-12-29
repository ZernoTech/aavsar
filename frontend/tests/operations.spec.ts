import { expect, test } from "@playwright/test";

const venue = { id: "v", name: "Test Venue", address: "Test Road" };
const hall = {
  id: "hall", venue_id: "v", name: "Main Hall", active: true,
  space_type: "BANQUET_HALL", capacity: 300, facilities: ["AC"],
};
const lawn = { ...hall, id: "lawn", name: "Garden", space_type: "LAWN" };
const archived = { ...hall, id: "old", name: "Old Room", active: false };
const event = {
  id: "b", enquiry_id: "e", event_name: "Spring wedding", customer: "Test customer",
  guests: 200, stage: "Confirmed", starts: "2027-04-30T18:00", ends: "2027-05-02T00:00",
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({
    json: { id: "tenant", name: "Test business", role_code: "OWNER",
      subscription_status: "Active", paid_until: "2028-01-01T00:00:00Z" },
  }));
  await page.route("**/api/auth/csrf", route => route.fulfill({ json: { token: "test" } }));
  await page.route("**/api/venues", route => route.fulfill({
    json: { venues: [venue], halls: [hall, lawn, archived] },
  }));
  await page.route("**/api/bookings/reports?*", route => route.fulfill({
    json: { bookings: 0, conversion: [], trend: [] },
  }));
  await page.route("**/api/contacts", route => route.fulfill({
    json: {
      customers: [{ id: "c", name: event.customer, phone: "9999999999", email: "" }],
      enquiries: [{
        id: "e", customer_id: "c", event_name: event.event_name, status: "New",
        source: "Walk-in", guests: 200, start_date: "2027-04-30", end_date: "2027-05-01",
        follow_up: "2027-04-10", notes: "",
      }],
      spaces: ["hall", "old"].map(hall_id => ({ enquiry_id: "e", hall_id })),
    },
  }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New booking" })).toBeVisible();
});

test("Venue filters exclude archived spaces and a refused restoration stays archived", async ({ page }) => {
  await page.route("**/api/venues/v/halls/old", route => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().headers()["x-csrf-token"]).toBe("test");
    expect(route.request().postDataJSON()).toEqual({ active: true });
    return route.fulfill({ status: 422 });
  });
  await page.getByRole("navigation").getByText("Venues & spaces").click();
  await page.getByLabel("Minimum guests").fill("250");
  await expect(page.getByText(/2 active spaces match/)).toBeVisible();
  await expect(page.getByText("Old Room")).toHaveCount(0);
  await page.getByText("Clear filters").click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("status")).toContainText("Active space limit reached");
  await expect(page.getByText("Archived", { exact: true })).toBeVisible();
});

test("Editing keeps archived preferences but availability checks only active spaces", async ({ page }) => {
  await page.route("**/api/contacts/enquiries/e", route => {
    expect(route.request().method()).toBe("PUT");
    expect(route.request().postDataJSON()).toMatchObject({
      customerId: "c", spaces: ["hall", "old"], start: "2027-04-30", end: "2027-05-01",
      status: "New", followUp: "2027-04-10",
    });
    return route.fulfill({ status: 204 });
  });
  await page.route("**/api/calendar?*", route => route.fulfill({ json: [] }));
  await page.route("**/api/calendar/check", route => {
    const body = route.request().postDataJSON();
    expect(body.start).toBe("2027-04-30T00:00");
    expect(body.end).toBe("2027-05-02T00:00");
    expect(body.spaces).toEqual(["hall"]);
    return route.fulfill({ json: [{ ...event, hall_id: "hall", starts: "2027-05-01T17:00" }] });
  });
  await page.getByRole("button", { name: "New booking" }).click();
  await page.getByText("Edit enquiry").click();
  await expect(page.getByLabel(/Old Room/)).toBeChecked();
  await page.getByText("Save enquiry").click();
  await page.getByText("Check availability", { exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("overlap");
  await expect(page.getByLabel(/Old Room/)).toHaveCount(0);
  await expect(page.getByText("Confirm booking")).toHaveCount(0);
});

test("A multi-space overnight booking counts once and excludes the midnight end date", async ({ page }) => {
  await page.route("**/api/calendar?*", route => route.fulfill({
    json: ["hall", "lawn"].map(hall_id => ({ ...event, hall_id })),
  }));
  await page.getByRole("navigation").getByText("Calendar").click();
  await page.getByLabel("Jump to date").fill("2027-05-01");
  await expect(page.getByRole("button", { name: "1 May 2027, 1 booking", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "2 May 2027, 0 bookings", exact: true })).toBeVisible();
  await expect(page.getByText("View booking")).toHaveCount(1);
  await page.getByLabel("Filter spaces").selectOption("lawn");
  await expect(page.getByText("View booking")).toHaveCount(1);
  await page.getByLabel("Filter spaces").selectOption("old");
  await expect(page.getByText("View booking")).toHaveCount(0);
  // An archived space can filter historical events, but can't be reserved again.
  await page.getByRole("button", { name: "Check availability" }).click();
  await expect(page.getByText("Check spaces", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check availability" })).toBeDisabled();
  await expect(page.getByLabel(/Old Room/)).toHaveCount(0);
});

test("Closeout waits for both equipment reconciliation and the outstanding balance", async ({ page }) => {
  const booking = { ...event, stage: "Completed", agreed: 90000, paid: 20000, currency: "INR" };
  const allocation = {
    booking_id: event.id, name: "Table", item_id: "t", quantity: 1,
    issued_at: event.starts, settled_at: null as string | null,
  };
  await page.route("**/api/bookings", route => route.fulfill({
    json: { bookings: [booking], tasks: [], stock: [allocation], history: [], staff: [], items: [] },
  }));
  await page.getByRole("navigation").getByText("Bookings").click();
  await page.getByText("View booking").click();
  const close = page.getByRole("button", { name: "Close booking" });
  await expect(close).toBeDisabled();
  await expect(page.getByText("Reconcile issued equipment.")).toBeVisible();
  booking.paid = booking.agreed;
  await page.getByText("Refresh", { exact: true }).click();
  await expect(page.getByText("Collect the remaining balance.")).toHaveCount(0);
  await expect(close).toBeDisabled();
  allocation.settled_at = event.ends;
  await page.getByText("Refresh", { exact: true }).click();
  await expect(close).toBeEnabled();
});
