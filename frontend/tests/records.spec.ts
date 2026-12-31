import { test, expect } from "@playwright/test";

const event = {
  id: "one", enquiry_id: "e1", event_name: "Evening reception", customer: "Test guest",
  starts: "2027-04-12T18:00", ends: "2027-04-13T00:00", guests: 80, stage: "Preparing",
  currency: "INR", agreed: 90000, paid: 20000, spaces: "Main hall", phone: "1234567890",
};
const second = { ...event, id: "two", starts: event.ends, ends: "2027-04-13T12:00" };
const staff = { id: "a1", name: "Test coordinator", job: "Manager", active: true };
const task = { id: "t", title: "Stage setup", staff_id: staff.id, assignee: staff.name, done: false };

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({
    json: { id: "test", name: "Test venue", role_code: "OWNER",
      subscription_status: "Active", paid_until: "2028-01-01T00:00:00Z" },
  }));
  await page.route("**/api/auth/csrf", route => route.fulfill({ json: { token: "test" } }));
  await page.route("**/api/venues", route => route.fulfill({ json: { venues: [], halls: [] } }));
  await page.route("**/api/bookings/reports?*", route =>
    route.fulfill({ json: { bookings: 0, conversion: [], trend: [] } }));
  await page.route("**/api/bookings", route => route.fulfill({
    json: {
      bookings: [event, second, { ...second, id: "cancelled", stage: "Cancelled" }],
      staff: [staff], history: [], receipts: [], suppliers: [], recoveries: [],
      tasks: [
        { ...task, booking_id: event.id, due_on: "2001-01-01" },
        { ...task, booking_id: "cancelled", id: "t2", title: "Cancelled task", due_on: "2001-01-01" },
      ],
      items: [{ id: "chairs", name: "Test seats", quantity: 100, category: "Seating", unit: "piece", minimum: 1 }],
      stock: [
        { item_id: "chairs", booking_id: event.id, quantity: 40, issued_at: event.starts },
        { item_id: "chairs", booking_id: second.id, quantity: 60 },
        { item_id: "chairs", booking_id: "cancelled", quantity: 90, released_at: event.starts },
      ],
    },
  }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Test venue" })).toBeVisible();
});

test("An earlier quotation prints its original customer and terms without private notes", async ({ page }) => {
  const original = {
    ...event, customer: "Original guest", business: "Test venue",
    start_date: "2027-04-12", end_date: "2027-04-13",
  };
  const earlier = {
    id: "q1", revision: 1, issued_at: "2027-04-01", currency: "INR",
    offered_total: 30000.25, standard_total: 30000.25,
    terms: "Includes setup", internal_note: "Internal margin",
    snapshot: {
      event: original,
      items: [{ description: "Hall booking", rate: 30000.25, quantity: 1 }],
    },
  };
  const latest = {
    ...earlier, id: "q2", revision: 2, terms: "Revised terms", accepted_at: "2027-04-02",
    snapshot: { ...earlier.snapshot, event: { ...original, customer: "Updated guest" } },
  };
  await page.route("**/api/quotes/e1", route =>
    route.fulfill({ json: { event, catalogue: [], history: [latest, earlier] } }));
  await page.getByRole("navigation").getByText("Bookings").click();
  await page.getByText("View booking").first().click();
  await page.getByText("Quotation & receipts").click();
  const sheet = page.locator(".quoteSheet");
  await expect(sheet).toContainText("Updated guest");
  await page.getByRole("button", { name: "Rev 1" }).click();
  await expect(page.getByText(/Private note.*Internal margin/)).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Original guest");
  await expect(sheet).toContainText("Includes setup");
  await expect(sheet).toContainText(/INR\s*30,000\.25/);
  await expect(sheet).toContainText("Superseded");
  await expect(page.getByText(/Internal margin/)).toBeHidden();
  await expect(page.getByText("Payments & receipts")).toBeHidden();
});

test("An interrupted payment blocks retries until the ledger is checked", async ({ page }) => {
  const quote = {
    id: "q1", revision: 1, accepted_at: "2027-04-01", offered_total: 90000,
    snapshot: { event: { ...event, start_date: "2027-04-12", end_date: "2027-04-13" }, items: [] },
    currency: "INR",
  };
  await page.route("**/api/quotes/e1", route =>
    route.fulfill({ json: { event, catalogue: [], history: [quote] } }));
  let writes = 0;
  await page.route("**/api/payments/e1", route => {
    if (route.request().method() === "POST") {
      writes++;
      expect(route.request().headers()["x-csrf-token"]).toBe("test");
      expect(route.request().postDataJSON()).toMatchObject({
        quoteId: "q1", amount: "70000", previous: 1,
      });
      return route.abort();
    }
    const receipts = [{ receipt_id: "r1", sequence_no: 1, amount: 20000, balance_after: 70000,
      method: "Cash", reference: "Advance <b>ledger</b>", received_on: "2027-04-01", recorded_at: "2027-04-01" }];
    if (writes) receipts.push({ ...receipts[0], receipt_id: "r2", sequence_no: 2, amount: 70000,
      reference: "Final only", balance_after: 0 });
    return route.fulfill({ json: { receipts, paid: writes ? 90000 : 20000, balance: writes ? 0 : 70000 } });
  });
  await page.getByRole("navigation").getByText("Bookings").click();
  await page.getByText("View booking").first().click();
  await page.getByText(/Collect balance/).click();
  await page.getByLabel(/Amount received/).fill("70000");
  page.once("dialog", dialog => dialog.accept());
  const submit = page.getByText("Record & issue receipt");
  await submit.click();
  await expect(page.getByRole("status")).toContainText("Payment status uncertain");
  await expect(submit).toBeDisabled();
  await page.getByText("Refresh history").click();
  await expect(page.getByText("Paid in full")).toBeVisible();
  await page.getByText("View receipt #1").click();
  await page.emulateMedia({ media: "print" });
  const sheet = page.locator(".quoteSheet");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Advance received");
  await expect(sheet).toContainText("20,000.00");
  await expect(sheet).toContainText("70,000.00");
  await expect(sheet).toContainText("Advance <b>ledger</b>");
  await expect(sheet.locator("b").filter({ hasText: "ledger" })).toHaveCount(0);
  await expect(sheet).not.toContainText("Final only");
  expect(writes).toBe(1);
});

test("Back-to-back bookings reuse stock and released items do not consume capacity", async ({ page }) => {
  await page.route("**/api/bookings/receipts", route => route.fulfill({ json: [] }));
  await page.getByRole("navigation").getByText("Inventory").click();
  await page.getByLabel("From", { exact: true }).fill(event.starts);
  await page.getByLabel("Until", { exact: true }).fill(second.ends);
  await expect(page.getByText("On hand 60")).toBeVisible();
  await expect(page.getByText("Available for entire period 40")).toBeVisible();
  await page.getByLabel("Until", { exact: true }).fill(event.ends);
  await expect(page.getByText("Available for entire period 60")).toBeVisible();
});

test("Cancelled bookings do not count toward open assignments or overdue tasks", async ({ page }) => {
  await page.getByRole("navigation").getByText("Staff", { exact: true }).click();
  await expect(page.getByText(/1 active staff · 1 open tasks · 1 overdue/)).toBeVisible();
  await expect(page.getByText("Deactivate", { exact: true })).toBeDisabled();
  await page.getByText(/View tasks · 1 open/).click();
  await expect(page.getByText("Stage setup")).toBeVisible();
  await expect(page.getByText("Cancelled task")).toBeVisible();
  await page.getByLabel("Task status").selectOption("Overdue");
  await expect(page.getByText("Cancelled task")).toHaveCount(0);
  await expect(page.getByText("Stage setup")).toBeVisible();
});

test("Conflicting expense edits keep the draft and the last recorded revision separate", async ({ page }) => {
  await page.route("**/api/bookings/expenses", route => route.fulfill({ json: [{
    ...event, event_date: "2027-04-12", cost_revision: 2, direct_cost: 30000, sales: 90000, itemised: true,
  }] }));
  await page.route("**/api/bookings/one/expenses", route => {
    if (route.request().method() === "PUT") {
      expect(route.request().postDataJSON().revision).toBe(2);
      return route.fulfill({ status: 409 });
    }
    return route.fulfill({ json: [2, 1].map(revision => ({
      revision, category: "Labour", date: "2027-04-12", amount: revision === 2 ? 30000 : 15000,
      previous_total: null, payee: "", description: "", recorded_by: "owner1", recorded_at: "2027-04-12",
    })) });
  });
  await page.getByRole("navigation").getByText("Expenses").click();
  await page.getByText("Review expenses").click();
  const amount = page.getByLabel("Amount (INR)");
  await expect(amount).toHaveValue("30000");
  await amount.fill("35000.25");
  await expect(page.getByText(/Contribution before overhead.*54,999.75/)).toBeVisible();
  page.once("dialog", d => d.accept());
  await page.getByText("Save expenses").click();
  await expect(page.getByRole("status")).toContainText("Costs changed in another session");
  await expect(amount).toHaveValue("35000.25");
  await page.getByText("Expense history").click();
  await expect(page.getByText(/Revision 2.*30,000.00/)).toBeVisible();
});
