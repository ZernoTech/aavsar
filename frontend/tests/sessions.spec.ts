import { expect, test } from "@playwright/test";

for (const width of [390, 1366]) {
  for (const status of [401, 403]) {
    test("Session rejection " + status + " clears private history at " + width, async ({ page }) => {
      await page.setViewportSize({ width, height: 850 });
      let revoked = false;
      let backgroundChecked = false;
      const device = "Private test browser";
      const at = "2026-12-28T21:30:00Z";
      await page.route("**/api/**", route => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (path === "/api/auth/me") {
          if (revoked) {
            if (request.headers()["x-aavsar-background"] === "1") backgroundChecked = true;
            return route.fulfill({ status });
          }
          return route.fulfill({ json: {
            id: "one", name: "Session Hall", role_code: "OWNER", subscription_status: "Expired",
          } });
        }
        expect(path).toBe("/api/auth/sessions");
        return route.fulfill({ json: {
          devices: [{ id: "here", label: device, current: true, method: "PASSWORD", started: at, last: at }],
          history: [{ event: "PASSWORD_FAILED", device, at }],
        } });
      });
      await page.goto("/");
      await page.getByText(/Sign-in history/).click();
      await expect(page.getByText("Failed password sign-in")).toBeVisible();
      await expect(page.getByText(device).first()).toBeVisible();
      revoked = true;
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      const expectSignedOut = async () => {
        await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
        await expect(page.getByText(/Session Hall|Private test browser|Failed password sign-in/)).toHaveCount(0);
      };
      await expectSignedOut();
      expect(backgroundChecked).toBe(true);
      await page.reload();
      await expectSignedOut();
    });
  }

  test("Owner sessions and audit history at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const at = "2026-12-28T21:30:00Z";
    const current = { id: "here", label: "Edge on Windows", current: true, method: "PASSWORD", started: at, last: at };
    const remote = { ...current, id: "other", label: "Chrome on Android", current: false, method: "EMAIL_OTP" };
    let devices = [current, remote, { ...remote, id: "third", label: "Safari on iPhone" }];
    await page.route("**/api/**", route => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/auth/me") return route.fulfill({
        json: { id: "one", name: "Hall", role_code: "OWNER", subscription_status: "Expired" },
      });
      if (path === "/api/auth/csrf") return route.fulfill({ json: { token: "test" } });
      if (path === "/api/auth/sessions") return route.fulfill({
        json: { devices, history: [{ event: "PASSWORD_FAILED", device: current.label, at }] },
      });
      expect(request.method()).toBe("DELETE");
      expect(request.headers()["x-csrf-token"]).toBe("test");
      if (path === "/api/auth/sessions/other") devices = devices.filter(d => d.id !== "other");
      else {
        expect(path).toBe("/api/auth/sessions/others");
        devices = [current];
      }
      return route.fulfill({ status: 204 });
    });
    await page.goto("/");
    const badge = page.getByText("This browser", { exact: true });
    await expect(badge).toBeVisible();
    await page.getByText(/Sign-in history/).click();
    await expect(page.getByText("Failed password sign-in")).toBeVisible();
    const remove = page.getByRole("button", { name: "Sign out this device" });
    await expect(remove).toHaveCount(2);
    page.on("dialog", dialog => dialog.accept());
    await remove.first().click();
    await expect(page.getByText("Chrome on Android")).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out all other devices" }).click();
    await expect(remove).toHaveCount(0);
    await expect(badge).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
