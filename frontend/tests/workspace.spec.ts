import { test, expect, type Page } from "@playwright/test";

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
