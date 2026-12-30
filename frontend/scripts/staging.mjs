// Integration checks for Check Aavsar Staging.cmd. No live URL or mailbox inputs.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { preview } from "vite";

const [directory, ...ports] = process.argv.slice(2);
const root = realpathSync(directory);
const frontend = fileURLToPath(new URL("../", import.meta.url));
assert.equal(dirname(root), realpathSync(join(frontend, "../backend/target")));
assert.match(basename(root), /^stage-[0-9a-f]{32}$/);
assert.equal(ports.length, 3);
assert.equal(new Set(ports).size, 3);
for (const port of ports) assert.ok(/^\d+$/.test(port) && +port >= 1024 && +port <= 65535);
const [runtime, platform, website] = ports;
const ownerURL = "https://127.0.0.1:" + website;
const platformURL = "http://127.0.0.1:" + platform;
const operator = process.env.AAVSAR_STAGE_OPERATOR;
assert.ok(operator);
delete process.env.AAVSAR_STAGE_OPERATOR;

function stagingCertificate() {
  const store = join(root, "preview.p12");
  const passphrase = randomBytes(32).toString("hex");
  execFileSync("keytool.exe", [
    "-genkeypair", "-alias", "stage", "-keystore", store, "-storetype", "PKCS12",
    "-storepass:env", "AAVSAR_STAGE_STORE", "-keyalg", "RSA", "-keysize", "2048",
    "-dname", "CN=127.0.0.1", "-ext", "SAN=ip:127.0.0.1", "-validity", "1", "-noprompt",
  ], { env: { ...process.env, AAVSAR_STAGE_STORE: passphrase }, windowsHide: true });
  return { pfx: readFileSync(store), passphrase };
}

async function newPage(browser, baseURL) {
  // Only disposable website contexts accept the one-day local certificate.
  const context = await browser.newContext({
    baseURL, ignoreHTTPSErrors: baseURL === ownerURL, serviceWorkers: "block",
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  return page;
}

function previewCode(email) {
  const inbox = join(root, "ZERNO", "Aavsar", "MailPreview");
  const messages = readdirSync(inbox).map(file => readFileSync(join(inbox, file), "utf8"))
    .filter(message => message.startsWith("To: " + email + "\n"));
  assert.equal(messages.length, 1, "Expected exactly one registration preview");
  const code = messages[0].match(/^\d{6}$/m)?.[0];
  assert.ok(code, "Registration code missing from preview");
  return code;
}

async function register(browser, label) {
  const page = await newPage(browser, ownerURL);
  const name = "Staging " + label;
  const email = label.toLowerCase() + "@staging.test";
  const button = name => page.getByRole("button", { name, exact: true });
  await page.goto("/");
  assert.equal((await page.request.get("/api/venues")).status(), 401);
  await button("Register").click();
  await page.getByLabel("Business name").fill(name);
  await page.getByLabel("Owner email", { exact: true }).fill(email);
  await button("Send verification code").click();
  const field = page.getByLabel(/6-digit email code/);
  await field.waitFor();
  await field.fill(previewCode(email));
  await page.getByLabel("New password", { exact: true }).fill("A1!" + randomBytes(6).toString("hex"));
  await button("Start 30-day trial").click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
  const cookie = (await page.context().cookies()).find(item => item.name === "STAGEruntime");
  assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === "Lax", "Owner cookie flags");
  const profile = await (await page.request.get("/api/auth/me")).json();
  assert.equal(profile.name, name);
  assert.equal(profile.subscription_status, "Trial");
  const { token } = await (await page.request.get("/api/auth/csrf")).json();
  const headers = { "X-CSRF-TOKEN": token };
  const data = { name: name + " Venue", address: "Test address" };
  assert.equal((await page.request.post("/api/venues", { data })).status(), 403);
  const created = await page.request.post("/api/venues", { data, headers });
  assert.equal(created.status(), 201);
  const { id } = await created.json();
  assert.ok(id);
  return { page, id, data, headers, name };
}

async function checkTenants(owners) {
  for (const owner of owners) {
    const other = owners.find(item => item !== owner);
    const result = await owner.page.request.put("/api/venues/" + other.id, {
      data: owner.data, headers: owner.headers,
    });
    assert.equal(result.status(), 404, "Cross-business update must be hidden");
  }
  for (const { page, id, data } of owners) {
    const { venues } = await (await page.request.get("/api/venues")).json();
    assert.deepEqual(venues, [{ id, ...data }], "Only this owner's unchanged venue should be visible");
  }
}

async function checkBooking(owner, other) {
  const { request } = owner.page;
  async function post(path, data, status = 201) {
    const result = await request.post("/api/" + path, { headers: owner.headers, data });
    assert.equal(result.status(), status, path + " returned " + result.status());
    return result;
  }
  const receivedOn = new Date().toISOString().slice(0, 10);
  const april = (Number(receivedOn.slice(0, 4)) + 1) + "-04-";
  const hall = await post("venues/" + owner.id + "/halls", { name: "Rose Hall", capacity: 200 });
  const spaces = [(await hall.json()).id];
  const customer = await post("contacts/customers", {
    name: "Test Customer", phone: "0000000000", email: "guest@staging.test",
  });
  const enquiry = await post("contacts/enquiries", {
    customerId: (await customer.json()).id, event: "Two-day rehearsal", guests: 100,
    start: april + "12", end: april + "13", spaces, source: "Walk-in", status: "New", notes: "",
  });
  const { id } = await enquiry.json();
  const quote = "quotes/" + id;
  await post(quote, {
    previous: 0, currency: "INR", items: [{ description: "Hall rental", quantity: 2, rate: 50000 }],
    total: 90000, terms: "", note: "",
  });
  await post(quote + "/1/accept", {}, 204);
  const { history } = await (await request.get("/api/" + quote)).json();
  const dates = { start: april + "12T00:00", end: april + "14T00:00", spaces };
  const confirm = "calendar/confirm/" + id;
  await post(confirm, dates, 412);
  await post("payments/" + id, {
    requestId: randomUUID(), quoteId: history[0].id, previous: 0,
    receivedOn, amount: 30000, method: "Cash", reference: "Staging advance",
  }, 200);
  const booking = await (await post(confirm, dates)).json();
  for (const day of ["12", "13", "14"]) {
    const period = { spaces, start: april + day + "T00:00", end: april + day + "T01:00" };
    const conflicts = await (await post("calendar/check", period, 200)).json();
    assert.deepEqual(conflicts.map(event => event.id), day === "14" ? [] : [booking.id]);
  }
  const report = "/api/bookings/reports?from=" + april + "12&to=" + april + "13";
  const ownReport = await (await request.get(report)).json();
  assert.equal(ownReport.events.length, 1);
  assert.deepEqual(ownReport.totals, [{ currency: "INR", agreed: 90000, balance: 60000, collected: 0 }]);
  const otherReport = await (await other.page.request.get(report)).json();
  assert.deepEqual(otherReport.events, []);
  assert.deepEqual(otherReport.totals, []);
  assert.equal((await other.page.request.get("/api/payments/" + id)).status(), 404);
}

async function checkPlatform(browser, owners) {
  const page = await newPage(browser, platformURL);
  await page.goto("/platform.html");
  assert.equal(new URL(page.url()).pathname, "/login");
  await page.locator('[name="username"]').fill("zerno");
  await page.locator('[name="password"]').fill(operator);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL(platformURL + "/platform.html");
  const businesses = await (await page.request.get("/platform/businesses")).json();
  assert.deepEqual(businesses.map(row => row.business).sort(), owners.map(owner => owner.name).sort());
  assert.ok(businesses.every(row => row.status === "Trial"));
}

const server = await preview({
  root: frontend, configFile: false, envDir: false, appType: "mpa",
  preview: {
    host: "127.0.0.1", port: +website, strictPort: true, cors: false,
    https: stagingCertificate(), proxy: { "/api/": "http://127.0.0.1:" + runtime },
  },
});
let browser;
try {
  browser = await chromium.launch({ channel: "msedge", headless: true });
  const probe = await newPage(browser, ownerURL);
  assert.equal((await (await probe.request.get("/api/health")).json()).status, "UP");
  for (const path of ["/platform.html", "/platform/businesses", "/actuator/prometheus"]) {
    assert.equal((await probe.request.get(path, { maxRedirects: 0 })).status(), 404, path);
  }
  console.log("  HTTPS owner site, API proxy and private route checks passed.");
  const owners = [await register(browser, "Rose"), await register(browser, "Lotus")];
  await checkTenants(owners);
  console.log("  Two OTP registrations, trial accounts, session cookies, CSRF and venue isolation passed.");
  await checkBooking(...owners);
  console.log("  Two-day booking, advance payment, availability and separate financial reports passed.");
  await checkPlatform(browser, owners);
  console.log("  ZERNO sign-in and separate subscription directory passed.");
} finally {
  await browser?.close();
  await server.close();
}
