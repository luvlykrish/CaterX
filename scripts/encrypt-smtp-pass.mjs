import { readFile, writeFile, mkdir } from "node:fs/promises";
import { randomBytes, createCipheriv } from "node:crypto";
import path from "node:path";

const root = process.cwd();
const envPath = path.join(root, ".env");
const encryptDir = path.join(root, ".encrypt");

const envText = await readFile(envPath, "utf8");
const match = envText.match(/^SMTP_PASS=(?:"([^"]+)"|'([^']+)'|([^\r\n]+))$/m);
const smtpPass = (match?.[1] ?? match?.[2] ?? match?.[3] ?? "").trim();
if (!smtpPass) throw new Error("SMTP_PASS was not found in .env");

await mkdir(encryptDir, { recursive: true });
const key = randomBytes(32);
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, iv);
const ciphertext = Buffer.concat([cipher.update(smtpPass, "utf8"), cipher.final()]);
const authTag = cipher.getAuthTag();

await writeFile(path.join(encryptDir, "smtp-key.bin"), key, { mode: 0o600 });
await writeFile(path.join(encryptDir, "smtp-pass.enc.json"), JSON.stringify({
  algorithm: "aes-256-gcm",
  iv: iv.toString("base64"),
  ciphertext: ciphertext.toString("base64"),
  authTag: authTag.toString("base64"),
}), { mode: 0o600 });

const cleanedEnv = envText
  .replace(/^SMTP_PASS=.*(?:\r?\n)?/m, "")
  .replace(/\n{3,}/g, "\n\n");
await writeFile(envPath, cleanedEnv, { mode: 0o600 });

console.log("Encrypted SMTP password into .encrypt/ and removed SMTP_PASS from .env.");
