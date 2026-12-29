// v1: authenticated header, random salt, nonce, ciphertext and a 16-byte GCM tag.
// Only the caller's private staging directory may hold an unverified plaintext file.
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";

const magic = Buffer.from("AAVSAR01");
const headerSize = magic.length + 16 + 12;
const tagSize = 16;
const [action, source, target] = process.argv.slice(2);
const password = process.env.AAVSAR_RECOVERY;
delete process.env.AAVSAR_RECOVERY;

function key(header) {
  const salt = header.subarray(magic.length, magic.length + 16);
  return scryptSync(password, salt, 32, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 });
}

async function seal() {
  const header = Buffer.concat([magic, randomBytes(16), randomBytes(12)]);
  const cipher = createCipheriv("aes-256-gcm", key(header), header.subarray(-12));
  cipher.setAAD(header);
  const output = createWriteStream(target, { flags: "wx" });
  async function* encrypted() {
    yield header;
    for await (const chunk of createReadStream(source)) yield cipher.update(chunk);
    yield cipher.final();
    yield cipher.getAuthTag();
  }
  await pipeline(encrypted(), output);
}

async function unseal() {
  const file = await open(source, "r");
  try {
    const { size } = await file.stat();
    if (size <= headerSize + tagSize) throw new Error();
    const header = Buffer.alloc(headerSize);
    const tag = Buffer.alloc(tagSize);
    await file.read(header, 0, headerSize, 0);
    await file.read(tag, 0, tagSize, size - tagSize);
    if (!header.subarray(0, magic.length).equals(magic)) throw new Error();
    const cipher = createDecipheriv("aes-256-gcm", key(header), header.subarray(-12));
    cipher.setAAD(header);
    cipher.setAuthTag(tag);
    await pipeline(file.createReadStream({ start: headerSize, end: size - tagSize - 1 }),
      cipher, createWriteStream(target, { flags: "wx" }));
  } finally {
    await file.close();
  }
}

try {
  if (!password || !source || !target) throw new Error();
  if (action === "seal") await seal();
  else if (action === "unseal") await unseal();
  else throw new Error();
} catch {
  console.error("Archive operation failed. Check the recovery passphrase, archive integrity and free space.");
  process.exitCode = 1;
}
