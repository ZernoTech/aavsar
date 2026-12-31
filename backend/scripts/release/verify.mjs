// Offline only. A separate reviewer signs the exact manifest bytes. This tool
// has no signing key, deployment access, networking or shell commands.
import { createHash, createPublicKey, verify } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const hex = /^[0-9a-f]{64}$/;
function requireValid(value) {
  if (!value) throw new Error("Rejected release evidence");
}

async function digest(path) {
  requireValid((await lstat(path)).isFile());
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function inventory(directory, prefix = "") {
  requireValid((await lstat(directory)).isDirectory());
  const files = [];
  for (const name of (await readdir(directory)).sort()) {
    requireValid(!name.includes("\\") && !name.includes(":"));
    const path = join(directory,name);
    const attributes = await lstat(path);
    if (attributes.isDirectory()) {
      files.push(...await inventory(path, prefix + name + "/"));
    } else {
      requireValid(attributes.isFile());
      files.push([prefix + name,await digest(path)]);
    }
  }
  return files;
}

export async function manifest(root,revision) {
  requireValid(/^[0-9a-f]{40}$/.test(revision));
  const migrations = await inventory(join(root,"backend/src/main/resources/db/migration"));
  const site = await inventory(join(root,"frontend/dist"));
  requireValid(migrations.length && migrations.every(([name]) => /^V\d+__[^/]+\.sql$/.test(name)));
  requireValid(site.some(([name]) => name === "index.html"));
  const schema = createHash("sha256").update(JSON.stringify(migrations)).digest("hex");
  const backend = await digest(join(root,"backend/target/aavsar-0.0.1-SNAPSHOT.jar"));
  return Buffer.from(JSON.stringify({format:"aavsar-1",revision,schema,backend,site})+"\n");
}

export async function check(root,revision,schema,publicKey,signature) {
  requireValid(hex.test(schema) && publicKey.type==="public" && publicKey.asymmetricKeyType==="ed25519");
  const bytes = await manifest(root,revision);
  requireValid(JSON.parse(bytes).schema === schema && verify(null,bytes,publicKey,signature));
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    const [mode,revision,schema,key,signature] = process.argv.slice(2);
    if (mode === "manifest" && process.argv.length === 4) {
      process.stdout.write(await manifest(process.cwd(),revision));
    } else {
      requireValid(mode === "check" && process.argv.length === 7);
      const pem = await readFile(key,"utf8");
      requireValid(pem.startsWith("-----BEGIN PUBLIC KEY-----"));
      await check(process.cwd(),revision,schema,createPublicKey(pem),await readFile(signature));
      console.log("Signed release contents and supplied migration digest match.");
    }
  } catch {
    console.error("Release verification failed. Review the approved revision, schema and signed files.");
    process.exitCode = 1;
  }
}
