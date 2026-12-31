import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { strFromU8, unzipSync } from "fflate";

function owner(id: string, name: string) {
  return {
    id, name, role_code: "OWNER", subscription_status: "Trial",
    trial_active: true, trial_started_at: new Date().toISOString(),
    trial_ends_at: new Date(Date.now() + 86400000).toISOString(),
  };
}

async function focusWindow(page: Page) {
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/venues", route => route.fulfill({
    json: { venues: [{ id: "venue", name: "Hall" }], halls: [] },
  }));
  await page.route("**/api/bookings/reports?*", route => route.fulfill({
    json: { bookings: 0, conversion: [], trend: [] },
  }));
});

test("Reports load on demand and a missing screen leaves navigation usable", async ({ page }) => {
  await page.route("**/api/auth/me", route =>
    route.fulfill({ json: owner("one", "First Palace") }));
  let attempts = 0;
  // Match both the development module and the hashed production asset.
  await page.route(/\/(src\/reports\.tsx|assets\/reports-[\w-]+\.js)(\?.*)?$/, route => {
    attempts++;
    return attempts === 1 ? route.abort() : route.continue();
  });
  await page.goto("/");
  const heading = page.getByRole("heading", { name: "First Palace" });
  await expect(heading).toBeVisible();
  expect(attempts).toBe(0);
  const nav = page.getByRole("navigation");
  await nav.getByText("Reports").click();
  await expect(page.getByRole("alert")).toContainText("Could not load this screen");
  await nav.getByText("Overview").click();
  await expect(heading).toBeVisible();
  await nav.getByText("Reports").click();
  await page.getByRole("button", { name: "Reload Aavsar" }).click();
  await expect(heading).toBeVisible();
  await page.route("**/api/bookings/reports?*", route => route.fulfill({
    json: { days: 30, trend: [], costs: [], conversion: [], events: [],
      totals: [], collections: [], spaces: [], inventory: [], team: [] },
  }));
  await nav.getByText("Reports").click();
  await expect(page.getByText("No events overlap these dates.")).toBeVisible();
  expect(attempts).toBe(2);
});

test("Changing businesses on focus resets navigation and customer data", async ({ page }) => {
  let profile = owner("one", "First Palace");
  await page.route("**/api/auth/me", route => route.fulfill({ json: profile }));
  await page.route("**/api/contacts", route => route.fulfill({
    json: {
      customers: profile.id === "one"
        ? [{ id: "first", name: "First customer", phone: "1234567890", email: "" }]
        : [],
      enquiries: [], spaces: [],
    },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "New booking" }).click();
  await expect(page.getByText(/Choose an open enquiry below/)).toBeVisible();
  await page.getByRole("button", { name: "Find customer" }).click();
  await expect(page.getByText("First customer", { exact: true })).toBeVisible();

  profile = owner("two", "Second Palace");
  await focusWindow(page);
  await expect(page.getByRole("heading", { name: "Second Palace" })).toBeVisible();
  await page.getByRole("navigation").getByText("Customers").click();
  await expect(page.getByText(/Add a customer to record/)).toBeVisible();
  await expect(page.getByText("First customer", { exact: true })).toHaveCount(0);
});

for (const width of [390, 1280]) {
  test(`Report downloads preserve financial amounts and literal text at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const labels = ["=1+2", "  +3", "-7", "@Example", 'Hall "A", <b>Tea & lunch</b>'];
    await page.route("**/api/auth/me", route => route.fulfill({ json: owner("one", "Ledger Hall") }));
    await page.route("**/api/bookings/reports?*", route => route.fulfill({ json: {
      days: 2, trend: [], costs: [], conversion: [], spaces: [], inventory: [], team: [],
      totals: [{ currency: "INR", agreed: 250.25, collected: 125.25, balance: 125 }],
      collections: [{ currency: "INR", method: "Cash", amount: 125.25, receipts: 1 }],
      events: labels.map((name, index) => ({
        id: "event-" + index, event_name: name, spaces: "Hall", guests: 8,
        stage: "Confirmed", currency: "INR", agreed: 50.05, balance: 25,
        starts: "2027-04-12 17:00", ends: "2027-04-13 01:00",
      })),
    } }));
    await page.goto("/");
    await page.getByRole("navigation").getByText("Reports").click();
    const report = page.locator(".reports");
    await expect(report).toContainText(labels[4]);
    await expect(report.locator("b").filter({ hasText: "Tea & lunch" })).toHaveCount(0);
    const download = async (format: string) => {
      const pending = page.waitForEvent("download");
      await page.getByRole("button", { name: format, exact: true }).click();
      const file = await pending;
      expect(file.suggestedFilename()).toMatch(/^Aavsar-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.(csv|xlsx)$/);
      return readFile(await file.path());
    };
    const csv = (await download("CSV")).toString("utf8").split("\r\n");
    for (const [i, value] of labels.entries()) {
      const literal = i < 4 ? "'" + value : value.replaceAll('"', '""');
      expect(csv).toContain(`"Events","${i + 1}","event name","${literal}"`);
    }
    expect(csv).toContain('"Payments","1","amount","125.25"');
    expect(csv).toContain('"Totals","1","balance","125"');
    const files = unzipSync(await download("Excel"));
    const sheets = Object.entries(files).filter(([name]) => name.startsWith("xl/worksheets/"))
      .map(([, file]) => strFromU8(file));
    expect(sheets.length).toBeGreaterThan(0);
    for (const sheet of sheets) expect(sheet).not.toMatch(/<f(?:\s|>)/);
    const events = sheets.find(xml => xml.includes("event name"));
    for (const value of labels.slice(0, 4)) {
      expect(events).toContain(`t="inlineStr"><is><t xml:space="preserve">${value}</t></is>`);
    }
    expect(events).toContain("Hall &quot;A&quot;, &lt;b&gt;Tea &amp; lunch&lt;/b&gt;");
    expect(sheets.find(xml => xml.includes(">receipts<"))).toContain("<v>125.25</v>");
    await page.emulateMedia({ media: "print" });
    const text = await report.innerText();
    expect(text).toContain(labels[4]);
    expect(text).toContain("125.25");
  });

  test(`Switching business isolates reports, print and downloads at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const north = owner("north", "North Palace");
    const south = owner("south", "South Palace");
    let active = north;
    await page.route("**/api/auth/me", route => route.fulfill({ json: active }));
    await page.route("**/api/bookings/reports?*", route => route.fulfill({
      json: {
        days: 30, trend: [], costs: [], conversion: [], totals: [], collections: [],
        spaces: [], inventory: [], team: [],
        events: [{
          id: active.id, event_name: active === north ? "North wedding" : "South reception",
          spaces: "Hall", guests: 90, stage: "Confirmed", currency: "INR", agreed: 500, balance: 0,
          starts: "2027-04-12 17:00", ends: "2027-04-13 01:00",
        }],
      },
    }));
    await page.goto("/");
    const reports = page.getByRole("navigation").getByText("Reports");
    await reports.click();
    await expect(page.locator(".reports")).toContainText("North wedding");
    active = south;
    await focusWindow(page);
    await expect(page.getByRole("heading", { name: south.name })).toBeVisible();
    await expect(page.locator(".reports")).toHaveCount(0);
    await reports.click();
    await expect(page.locator(".reports")).toContainText("South reception");
    for (const format of ["CSV", "Excel"]) {
      const pending = page.waitForEvent("download");
      await page.getByRole("button", { name: format, exact: true }).click();
      const data = await readFile(await (await pending).path());
      const content = format === "CSV" ? data.toString("utf8")
        : Object.values(unzipSync(data)).map(file => strFromU8(file)).join("\n");
      expect(content).toContain(south.name);
      expect(content).toContain("South reception");
      expect(content).not.toMatch(/North Palace|North wedding/);
    }
    await page.emulateMedia({ media: "print" });
    const printed = await page.locator("body").innerText();
    expect(printed).toContain("South reception");
    expect(printed).not.toMatch(/North Palace|North wedding/);
  });
}

test("Sign out cancels a pending background session check", async ({ page }) => {
  const profile = owner("one", "First Palace");
  let hold = false;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/auth/me", async route => {
    if (hold) await pending;
    await route.fulfill({ json: profile });
  });
  await page.route("**/api/auth/csrf", route => route.fulfill({ json: { token: "test" } }));
  await page.route("**/api/auth/logout", route => {
    expect(route.request().headers()["x-csrf-token"]).toBe("test");
    return route.fulfill({ status: 204 });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: profile.name })).toBeVisible();
  hold = true;
  const check = page.waitForRequest("**/api/auth/me");
  await focusWindow(page);
  const request = await check;
  expect(request.headers()["x-aavsar-background"]).toBe("1");
  try {
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    await expect.poll(() => request.failure()).not.toBeNull();
  } finally {
    release();
  }
});
