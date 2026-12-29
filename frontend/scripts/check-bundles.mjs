import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const dist = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL(".vite/manifest.json", dist), "utf8"));
const entry = "index.html";
const dashboard = "src/workspace/Dashboard.tsx";

// Count shared imports once per cold visit. Deferred pages have their own
// budgets, so only follow static imports from each screen's entry points.
function measure(name, roots, limitKiB) {
  const files = new Set();
  function visit(key) {
    const chunk = manifest[key];
    if (!chunk) throw new Error("Missing bundle " + key);
    if (files.has(chunk.file)) return;
    files.add(chunk.file);
    for (const dependency of chunk.imports ?? []) visit(dependency);
  }
  roots.forEach(visit);

  let bytes = 0;
  let gzip = 0;
  for (const file of files) {
    const body = readFileSync(new URL(file, dist));
    bytes += body.length;
    gzip += gzipSync(body).length;
  }
  console.log(name, { files: files.size, bytes, gzip, limitKiB });
  if (gzip > limitKiB * 1024) {
    console.error(name + " exceeds its compressed JavaScript budget");
    process.exitCode = 1;
  }
}

measure("Sign-in", [entry], 80);
measure("Owner overview", [entry, dashboard], 90);
measure("Employee", [entry, "src/employee.tsx"], 85);
measure("Paused account", [entry, "src/workspace/Account.tsx"], 85);
measure("Owner reports", [entry, dashboard, "src/reports.tsx"], 100);
