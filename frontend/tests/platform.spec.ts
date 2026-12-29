import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Serve the actual Spring static resources without contacting a live admin server.
async function openDashboard(page: Page) {
  const root = "../backend/src/main/resources/static";
  const origin = "http://127.0.0.1:8083";
  await page.route(origin + "/platform.html", route =>
    route.fulfill({ contentType: "text/html", body: readFileSync(root + "/platform.html") }));
  await page.route(origin + "/platform/ui/*", route => {
    const path = new URL(route.request().url()).pathname;
    if (!/^\/platform\/ui\/[a-z]+\.(js|css)$/.test(path)) return route.abort();
    return route.fulfill({
      contentType: path.endsWith(".css") ? "text/css" : "text/javascript",
      body: readFileSync(root + path),
    });
  });
  await page.goto(origin + "/platform.html");
}

for (const width of [390, 1366])
  test("Platform renewal " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    let approved = false;
    let published = false;
    const requested = "2027-01-01T00:00:00.123456+00:00";
    await page.route("http://127.0.0.1:8083/**", async (route) => {
      const request = route.request();
      switch (new URL(request.url()).pathname) {
        case "/platform/invitations":
          if (request.method() === "GET")
            return route.fulfill({json:{mode:"preview", requests:[]}});
          expect(request.headers()["x-csrf-token"]).toBe("test");
          expect(request.postDataJSON()).toEqual({
            email:"owner@example.test",business:"Demo Hall",existing:false,mode:"preview",
          });
          return route.fulfill({status:204});
        case "/platform/session":
          return route.fulfill({
            json: {
              token: "test",
              plans: published
                ? [{ id: "p", name: "Venue", months: 1, inr: 999 }]
                : [],
            },
          });
        case "/platform/plans":
          expect(request.postDataJSON()).toEqual({
            name: "Venue",
            months: 1,
            inr: 999,
            spaces: 2,
            staff: 5,
          });
          published = true;
          return route.fulfill({ status: 204 });
        case "/platform/businesses":
          return route.fulfill({
            json: [
              {
                business: "Rose <Hall>",
                id: "one",
                status: approved ? "Active" : "Trial",
                requested: approved ? null : requested,
                history: approved
                  ? [
                      {
                        at: requested,
                        until: requested,
                        reference: "",
                        number: "RH-01122026-0001",
                        by: "zerno",
                      },
                    ]
                  : [],
              },
            ],
          });
        case "/platform/approve":
          expect(request.postDataJSON()).toEqual({
            id: "one",
            requested,
            through: "2030-01-01",
            reference: "",
          });
          approved = true;
          return route.fulfill({ status: 204 });
        default:
          return route.abort();
      }
    });
    await openDashboard(page);
    await page.getByText(/Owner invitations/).click();
    await page.getByLabel("Business name", {exact:true}).fill("Demo Hall");
    await page.getByLabel("Owner email").fill("owner@example.test");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByText("Create preview").click();
    await expect(page.getByText(/Local preview saved/)).toBeVisible();
    await page.getByText("Subscription plans & pricing").click();
    await page.getByLabel("Plan name").fill("Venue");
    await page.getByLabel("Full term price").fill("999");
    page.once("dialog", (dialog) => dialog.accept());
    await page.getByLabel("Active space limit").fill("2");
    await page.getByLabel("Active staff limit").fill("5");
    await page.getByText("Publish plan").click();
    await expect(page.getByText(/per month/)).toBeVisible();
    await expect(page.getByText("Rose <Hall>")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page
      .getByLabel("Filter subscriptions")
      .selectOption("Pending renewal");
    await page.getByLabel("Paid through").fill("2030-01-01");

    page.once("dialog", (dialog) => dialog.accept());
    await page.getByRole("button", { name: "Approve renewal" }).click();
    await expect(page.getByText("No matching businesses.")).toBeVisible();
    await page.getByLabel("Filter subscriptions").selectOption("Active");
    await page.getByText("Approval history").click();
    await expect(page.getByText(/RH-01122026-0001/)).toBeVisible();
  });

test("Plan renewal keeps the proposed date and targets only the selected business", async ({ page }) => {
  const requested = "2027-01-01T00:00:00.123456Z";
  const plan = { name: "Silver", months: 1, inr: 1999, spaces: 2, staff: 3 };
  const row = { requested, proposed_end: "2028-02-23", requested_plan: plan, history: [] };
  const submissions: unknown[] = [];
  await page.route("http://127.0.0.1:8083/**", route => {
    const request = route.request();
    switch (new URL(request.url()).pathname) {
      case "/platform/session":
        return route.fulfill({ json: { token: "token", plans: [] } });
      case "/platform/invitations":
        return route.fulfill({ json: { mode: "disabled", requests: [] } });
      case "/platform/businesses":
        return route.fulfill({ json: [
          { ...row, business: "Rose", id: "a", status: "Suspended" },
          { ...row, business: "Rose Garden", id: "b", status: "Active" },
        ] });
      case "/platform/approve":
        expect(request.headers()["x-csrf-token"]).toBe("token");
        submissions.push(request.postDataJSON());
        return route.fulfill({ status: 409 });
      default:
        return route.abort();
    }
  });
  await openDashboard(page);
  await expect(page.getByRole("heading", { name: "Rose", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve renewal" })).toHaveCount(1);
  await expect(page.getByLabel("Paid through")).toHaveValue("2028-02-23");
  await expect(page.getByLabel("Paid through")).not.toBeEditable();
  await expect(page.getByText(/Requested plan · Silver/)).toContainText("1,999.00 per month");
  await page.getByLabel("Approval reference").fill("CHECK-2");
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Approve renewal" }).click();
  await expect(page.getByText(/Refresh and check the request/)).toBeVisible();
  expect(submissions).toEqual([{ id: "b", requested, through: "2028-02-23", reference: "CHECK-2" }]);
  await expect(page.getByLabel("Approval reference")).toHaveValue("CHECK-2");
});
