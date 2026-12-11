import { readFile } from "node:fs/promises";
import { createDecipheriv } from "node:crypto";
import path from "node:path";

export async function getSmtpPassword(): Promise<string> {
  // Hosts such as Render have no local .encrypt/ folder, so SMTP_PASS from the environment is the fallback.
  const envPassword = process.env["SMTP_PASS"]?.trim();
  if (envPassword) return envPassword;

  const root = process.cwd();
  const [key, encryptedText] = await Promise.all([
    readFile(path.join(root, ".encrypt", "smtp-key.bin")),
    readFile(path.join(root, ".encrypt", "smtp-pass.enc.json"), "utf8"),
  ]);

  if (key.length !== 32) throw new Error("Invalid SMTP encryption key");
  const encrypted = JSON.parse(encryptedText) as {
    algorithm: string;
    iv: string;
    ciphertext: string;
    authTag: string;
  };
  if (encrypted.algorithm !== "aes-256-gcm") throw new Error("Unsupported SMTP encryption format");

  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.iv, "base64"));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
    decipher.final(),
  ]);
  return plaintext.toString("utf8");
}
