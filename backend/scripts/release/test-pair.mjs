// A local drill only. No keys or signatures are exported or used for deployment.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { check, manifest } from "./verify.mjs";

const [base, next, prior] = process.argv.slice(2);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");

async function prepare(rev) {
  assert.match(rev, /^[a-f0-9]{40}$/);
  const root = join(base, rev.slice(0,10));
  const { unzipSync } = createRequire(join(root, "frontend/package.json"))("fflate");
  const jar = await readFile(join(root,"backend/target/aavsar-0.0.1-SNAPSHOT.jar"));
  const prefix = "BOOT-INF/classes/db/migration/";
  const names = [];
  const files = unzipSync(jar, { filter({ name }) {
    names.push(name);
    return name.startsWith(prefix) && !name.endsWith("/");
  }});
  assert.equal(names.length, new Set(names).size);
  assert.ok(!names.some(name => /aavsar-rehearsal-only|Tests\.class$|\.(p12|pem|key|jks|env)$/i.test(name)));
  const dir = join(root,"backend/src/main/resources/db/migration");
  const migrations = (await readdir(dir)).sort();
  assert.deepEqual(Object.keys(files).sort(), migrations.map(name => prefix + name));
  for (const name of migrations) {
    assert.equal(sha256(files[prefix + name]), sha256(await readFile(join(dir,name))));
  }
  const bytes = await manifest(root,rev);
  const { schema, backend, site } = JSON.parse(bytes);
  assert.equal(backend,sha256(jar));
  assert.ok(site.every(([name]) => !/\.map$|(^|\/)\.env($|\.)|\.(p12|pem|key|jks)$/i.test(name)));
  console.log(JSON.stringify({ rev, schema, migrations: migrations.length, backend,
    webFiles: site.length, web: sha256(JSON.stringify(site)), inventory: sha256(bytes) }));
  return { root, rev, schema, signature: sign(null,bytes,privateKey) };
}

const candidate = await prepare(next);
const previous = await prepare(prior);
const verify = (slot, approval) => check(slot.root, approval.rev, candidate.schema, publicKey, approval.signature);
assert.equal(previous.schema, candidate.schema, "Schema change requires a separate recovery rehearsal");
await verify(previous, previous);
await verify(candidate, candidate);
await assert.rejects(verify(candidate, previous));
await assert.rejects(verify(previous, candidate));
await verify(previous, previous);
console.log("Local artifact verification passed for prior, candidate and rollback. Both mixed releases refused.");
