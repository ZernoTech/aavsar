import { expect, test } from "@playwright/test";

const email = "owner@example.test";
const password = "garden lanterns by the lake";
const challenge = "e156690e-9548-45e3-9529-8f0448207311";
const code = "012345";

test("Password and OTP limits show the server wait time", async ({ page }) => {
  await page.route("**/api/auth/*", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ status: 401 });
    if (path.endsWith("/csrf")) return route.fulfill({ json: { token: "test" } });
    return route.fulfill({ status: 429, headers: { "Retry-After": path.endsWith("/login") ? "900" : "35" } });
  });
  await page.goto("/");
  await page.getByLabel("Owner email or staff ID").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("15 minutes");
  await page.getByRole("button", { name: "Sign in with email OTP" }).click();
  await page.getByLabel("Owner email").fill(email);
  await page.getByRole("button", { name: "Send sign-in code" }).click();
  await expect(page.getByRole("status")).toContainText("35 seconds");
  await expect(page.getByLabel("Owner email")).toHaveValue(email);
});

for (const flow of ["login", "register", "reset"] as const) {
  test("Owner email OTP " + flow, async ({ page }) => {
    let authenticated = false;
    let resets = 0;
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const codeField = page.getByLabel(/6-digit email code/);
    const expectPrivate = async () => {
      const persisted = await page.evaluate(() =>
        JSON.stringify([location.href, localStorage, sessionStorage]));
      for (const value of [email, password, challenge, code, "csrf-fixture-token"]) {
        expect(persisted.includes(value) || persisted.includes(encodeURIComponent(value))).toBe(false);
      }
    };
    await page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      if (path === "/api/auth/sessions") return route.fulfill({ json: { devices: [], history: [] } });
      if (path === "/api/auth/me") {
        return authenticated
          ? route.fulfill({ json: { id: "test", name: "Test Hall", role_code: "OWNER", subscription_status: "Expired" } })
          : route.fulfill({ status: 401 });
      }
      if (path === "/api/auth/csrf") return route.fulfill({ json: { token: "csrf-fixture-token" } });
      expect(request.headers()["x-csrf-token"]).toBe("csrf-fixture-token");
      const body = request.postDataJSON();
      switch (path) {
        case "/api/auth/register":
          expect(body).toEqual({ email, business: "Test Hall" });
          return route.fulfill({ json: { challenge, preview: false } });
        case "/api/auth/forgot":
          expect(body).toEqual({ email });
          return route.fulfill({ status: 202, json: { challenge, preview: false } });
        case "/api/auth/send-login-code":
          expect(body).toEqual({ email });
          return route.fulfill({ status: 202, json: { preview: false } });
        case "/api/auth/login-code":
          expect(body).toEqual({ email, code: body.code });
          authenticated = body.code === code;
          return route.fulfill({ status: authenticated ? 204 : 401 });
        case "/api/auth/verify":
          expect(body).toEqual({ email, challenge, code, password });
          return route.fulfill({ status: 201 });
        case "/api/auth/login":
          expect(flow).toBe("register");
          expect(body).toEqual({ username: email, password });
          authenticated = true;
          return route.fulfill({ status: 204 });
        case "/api/auth/reset":
          resets++;
          expect(body).toEqual({ email, challenge, code, password, confirm: password });
          return route.fulfill({ status: 204 });
        default:
          throw Error("Unexpected API call " + path);
      }
    });
    await page.goto("/");
    if (flow === "register") {
      await button("Register").click();
      await page.getByLabel("Business name").fill("Test Hall");
    } else {
      await button(flow === "reset" ? "Forgot password?" : "Sign in with email OTP").click();
    }
    await page.getByLabel("Owner email", { exact: true }).fill(email);
    await button({ login: "Send sign-in code", register: "Send verification code", reset: "Send reset code" }[flow]).click();
    await expect(page.getByRole("button", { name: /Resend in/ })).toBeDisabled();
    await expectPrivate();
    if (flow === "login") {
      await codeField.fill("111111");
      await button("Verify and sign in").click();
      await expect(page.getByRole("status")).toContainText("Check the latest sign-in code");
      await codeField.fill(code);
      await button("Verify and sign in").click();
    } else {
      await codeField.fill(code);
      await page.getByLabel("New password", { exact: true }).fill(password);
      if (flow === "reset") {
        const confirm = page.getByLabel("Confirm new password", { exact: true });
        await confirm.fill("a different passphrase");
        await button("Reset password").click();
        await expect(page.getByRole("status")).toContainText("don’t match");
        expect(resets).toBe(0);
        await confirm.fill(password);
        await button("Reset password").click();
        await expect(page.getByRole("status")).toContainText("Password changed");
        expect(resets).toBe(1);
        await expect(button("Sign in")).toBeVisible();
        await expectPrivate();
        return;
      }
      await button("Start 30-day trial").click();
    }
    await expect(page.getByRole("heading", { name: "Test Hall" })).toBeVisible();
    await expectPrivate();
  });
}
