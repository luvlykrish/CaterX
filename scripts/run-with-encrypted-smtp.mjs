import { readFile } from "node:fs/promises";
import { createDecipheriv } from "node:crypto";
import path from "node:path";
import { spawn } from "node:child_process";

const mode = process.argv[2] || "dev";
const root = process.cwd();
const encryptedDir = path.join(root, ".encrypt");

async function loadSmtpPassword() {
  const [key, text] = await Promise.all([
    readFile(path.join(encryptedDir, "smtp-key.bin")),
    readFile(path.join(encryptedDir, "smtp-pass.enc.json"), "utf8"),
  ]);
  if (key.length !== 32) throw new Error("Invalid SMTP encryption key");
  const encrypted = JSON.parse(text);
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.iv, "base64"));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

const env = { ...process.env };
try {
  env.SMTP_PASS = await loadSmtpPassword();
} catch (error) {
  console.error("Encrypted SMTP password is unavailable:", error instanceof Error ? error.message : error);
  process.exit(1);
}

let command;
let args;
if (mode === "start") {
  command = process.execPath;
  args = [path.join(root, ".output", "server", "index.mjs")];
} else {
  // Spawning .cmd shims without a shell fails with EINVAL on Windows, so run Vite's entry with node.
  command = process.execPath;
  args = [path.join(root, "node_modules", "vite", "bin", "vite.js"), mode === "preview" ? "preview" : "dev"];
}

const child = spawn(command, args, { cwd: root, env, stdio: "inherit", shell: false });
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
