import { test, expect } from "@playwright/test";
test.use({
  baseURL: "http://127.0.0.1:5173",
  launchOptions: { channel: "msedge" },
});
for (const width of [1366, 390]) {
  test("owner journey at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    let logged = false;
    await page.route("**/api/auth/*", (route) => {
      const action = route.request().url().split("/").pop();
      if (action === "csrf") return route.fulfill({ json: { token: "test" } });
      if (action === "me")
        return logged
          ? route.fulfill({
              json: {
                id: "test",
                name: "Royal Palace Banquet",
                email: "owner@example.test",
                role_code: "OWNER",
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
    await page.goto("/");
    await page.getByLabel("Owner email").fill("owner@example.test");
    await page.getByLabel("Password").fill("sample-only-owner-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Royal Palace Banquet")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: "node_modules/overview-" + width + ".png",
      fullPage: true,
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByText("Set up venue").click();
    await page.getByLabel("Guest capacity").fill("300");
    await page.getByText("Save draft").click();
    await page.reload();
    await expect(page.getByText("1 of 3")).toBeVisible();
    await page.getByRole("button", { name: "Account", exact: true }).click();
    await expect(page.getByText("owner@example.test")).toBeVisible();
    await page.getByText("Sign out").last().click();
    await expect(page.getByText("Welcome back")).toBeVisible();
  });
}
