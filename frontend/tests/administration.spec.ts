import { expect, test } from "@playwright/test";

const plan = { name: "Silver", months: 1, inr: 1999, id: "silver", spaces: 2, staff: 2 };
const owner = {
  id: "tenant", name: "Test Banquet", role_code: "OWNER", subscription_status: "Active",
  current_plan: plan, paid_until: "2028-02-24T00:00:00+05:30",
  space_count: 2, staff_count: 2, plans: [plan],
};
const report = {
  days: 30, totals: [], events: [], collections: [], spaces: [], team: [], inventory: [],
  trend: [], costs: [], conversion: [], bookings: 0,
};

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", route => route.fulfill({ json: owner }));
  await page.route("**/api/auth/csrf", route => route.fulfill({ json: { token: "owner-token" } }));
  await page.route("**/api/venues", route => route.fulfill({ json: { venues: [], halls: [] } }));
  await page.route("**/api/bookings/reports?*", route => route.fulfill({ json: report }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: owner.name })).toBeVisible();
});

test("A failed report refresh clears the previous results and disables exports", async ({ page }) => {
  await page.getByRole("navigation").getByText("Reports").click();
  await expect(page.getByText("No events overlap these dates.")).toBeVisible();
  const csv = page.getByRole("button", { name: "CSV" });
  await expect(csv).toBeEnabled();
  await page.route("**/api/bookings/reports?*", route => route.fulfill({ status: 503 }));
  await page.getByText("Last month").click();
  await expect(page.getByRole("alert")).toContainText("Unable to load reports");
  await expect(csv).toBeDisabled();
  await expect(page.getByText("Excel")).toBeDisabled();
  await expect(page.getByText("Print / Save PDF")).toBeDisabled();
  await expect(page.getByText("Event register")).toHaveCount(0);
});

test("A withdrawn renewal option cannot replace the approved plan on refresh", async ({ page }) => {
  await page.getByRole("navigation").getByText("Account", { exact: true }).click();
  const select = page.getByLabel("Renewal plan");
  await select.selectOption(plan.id);
  await expect(page.getByText("Request renewal")).toBeEnabled();
  await page.route("**/api/auth/me", route => route.fulfill({
    json: { ...owner, plans: [{ ...plan, id: "basic", name: "Basic", spaces: 1 }] },
  }));
  await page.getByText("Refresh plans").click();
  await expect(select).toHaveValue("");
  await expect(page.getByText("Request renewal")).toBeDisabled();
  await expect(page.locator(".termSummary")).toContainText("Silver");
  await expect(page.locator(".termSummary")).toContainText("23 Feb 2028");
  await select.selectOption("basic");
  await expect(page.getByText(/archive at least 2 first/)).toBeVisible();
});

test("Stage management includes booking visibility and retains the revision on conflict", async ({ page }) => {
  const role = {
    name: "Stage lead", revision: 4, code: "stage", archived: false,
    team: false, stock: false, collections: false, quotations: false, bookings: false, manageStages: false,
  };
  await page.route("**/api/bookings/security", route => route.fulfill({
    json: { members: [], custom: [role, { ...role, code: "old", name: "Archived", archived: true }],
      history: [], activity: [], edits: [] },
  }));
  await page.route("**/api/bookings/roles/stage", route => {
    const request = route.request();
    expect(request.method()).toBe("PUT");
    expect(request.headers()["x-csrf-token"]).toBe("owner-token");
    expect(request.postDataJSON()).toEqual({
      revision: 4, archived: false, team: false, stock: false, collections: false,
      bookings: true, manageStages: true, quotations: false,
    });
    return route.fulfill({ status: 409 });
  });
  await page.getByRole("navigation").getByText("Users & security").click();
  await page.getByText(/Edit Stage lead/).click();
  await expect(page.getByText(/Edit Archived/)).toHaveCount(0);
  const manage = page.locator(".permissionEditor").getByLabel(/Manage booking stages/);
  await manage.check();
  page.once("dialog", dialog => dialog.accept());
  await page.getByText("Save permissions").click();
  await expect(page.getByText(/No change saved/)).toBeVisible();
  await expect(manage).toBeChecked();
  await page.getByText("Compare role permissions").click();
  await expect(page.getByRole("row", { name: /Stock viewer/ }).getByRole("cell"))
    .toHaveText(["No", "Yes", "No", "No", "No", "No"]);
  await expect(page.getByRole("row", { name: /Stage lead/ }).getByRole("cell"))
    .toHaveText(["No", "No", "No", "No", "No", "No"]);
});
