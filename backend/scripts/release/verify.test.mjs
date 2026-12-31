import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, manifest } from "./verify.mjs";

test("signed candidate, untrusted signer, changed revision, artifacts and rollback schema", async t => {
  const root = await mkdtemp(join(tmpdir(),"aavsar-verify-"));
  t.after(() => rm(root,{recursive:true,force:true}));
  for (const path of ["backend/target","backend/src/main/resources/db/migration","frontend/dist"]) {
    await mkdir(join(root,path),{recursive:true});
  }
  const migrate = join(root,"backend/src/main/resources/db/migration/V1__schema.sql");
  const backend = join(root,"backend/target/aavsar-0.0.1-SNAPSHOT.jar");
  const site = join(root,"frontend/dist/index.html");
  await writeFile(migrate,"select 1");
  await writeFile(backend,"jar-1");
  await writeFile(site,"page-1");
  const rev = "a".repeat(40);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const data = await manifest(root,rev);
  const schema = JSON.parse(data).schema;
  const sig = sign(null,data,privateKey);
  const verify = () => check(root,rev,schema,publicKey,sig);
  await verify();
  await assert.rejects(check(root,"b".repeat(40),schema,publicKey,sig));
  await assert.rejects(check(root,rev,schema,generateKeyPairSync("ed25519").publicKey,sig));
  await assert.rejects(check(root,rev,"0".repeat(64),publicKey,sig));
  await writeFile(site,"page-2");
  await assert.rejects(verify());
  await writeFile(site,"page-1");
  await writeFile(backend,"jar-2");
  await assert.rejects(verify());
  await writeFile(backend,"jar-1");
  await verify();
  await writeFile(migrate,"select 2");
  const revised = await manifest(root,rev);
  await assert.rejects(check(root,rev,schema,publicKey,sign(null,revised,privateKey)));
  await writeFile(migrate,"select 1");
  await writeFile(join(root,"frontend/dist/unreviewed.js"),"extra");
  await assert.rejects(verify());
});
