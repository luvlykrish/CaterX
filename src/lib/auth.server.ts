import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { createHash, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import type { Db } from "mongodb";
import { ObjectId } from "mongodb";
import { getMongoDb } from "./mongodb";
import type { SessionUser } from "./auth.functions";

function secret() {
  const value = process.env["SESSION_SECRET"];
  if (!value) throw new Error("SESSION_SECRET is not configured");
  return new TextEncoder().encode(value);
}

function verificationTokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

const VERIFICATION_EMAIL_ERROR = "We could not send the verification email. Please try again in a few minutes.";

async function sendVerificationEmail(email: string, token: string) {
  const appUrl = (process.env["APP_URL"] || "http://localhost:8080").replace(/\/+$/, "");
  const verificationUrl = `${appUrl}/verify-email?token=${encodeURIComponent(token)}`;
  const subject = "Verify your CaterX account";
  const text = `Welcome to CaterX. Verify your email to activate your account: ${verificationUrl}\n\nThis link expires in 24 hours.`;
  const html = `<div style="font-family:Arial,sans-serif"><h2>Verify your CaterX account</h2><p>Choose the button below to verify ${email}.</p><p><a href="${verificationUrl}" style="display:inline-block;background:#e41062;color:#fff;padding:12px 18px;text-decoration:none;border-radius:6px">Verify email</a></p><p>This link expires in 24 hours.</p></div>`;

  // Render's free web services block SMTP ports, so an HTTPS email API is used when configured.
  const resendKey = process.env["RESEND_API_KEY"]?.trim();
  if (resendKey) {
    const from = process.env["EMAIL_FROM"]?.trim() || "CaterX <onboarding@resend.dev>";
    try {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [email], subject, text, html }),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) {
        console.error("Verification email rejected by Resend", response.status, await response.text());
        return false;
      }
      return true;
    } catch (error) {
      console.error("Verification email failed to send via Resend", error);
      return false;
    }
  }

  const smtpHost = process.env["SMTP_HOST"]?.trim();
  const smtpUser = process.env["SMTP_USER"]?.trim();
  const smtpPass = await (await import("./smtp-secret")).getSmtpPassword().catch(() => "");
  if (!smtpHost || !smtpUser || !smtpPass) {
    console.error("Verification email skipped: no RESEND_API_KEY and SMTP_HOST, SMTP_USER or SMTP password is missing");
    return false;
  }

  const port = Number(process.env["SMTP_PORT"] || "465");
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port,
    secure: (process.env["SMTP_SECURE"] || String(port === 465)) === "true",
    auth: { user: smtpUser, pass: smtpPass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  try {
    await transporter.sendMail({ from: `CaterX <${smtpUser}>`, to: email, subject, text, html });
    return true;
  } catch (error) {
    console.error("Verification email failed to send", error);
    return false;
  }
}

async function issueVerification(db: Db, userId: ObjectId, email: string) {
  const token = randomBytes(32).toString("hex");
  await db.collection("users").updateOne(
    { _id: userId },
    { $set: { email_verified: false, email_verification_token_hash: verificationTokenHash(token), email_verification_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000) } },
  );
  return sendVerificationEmail(email, token);
}


async function signSession(user: SessionUser) {
  return new SignJWT({ email: user.email, role: user.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(secret());
}

export async function verifySessionToken(token: string | null | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub || typeof payload["email"] !== "string") return null;
    const db = await getMongoDb();
    const record = await db.collection("users").findOne({ _id: ObjectId.createFromHexString(payload.sub) });
    if (!record?.["email_verified"] || record["email"] !== payload["email"]) return null;
    return { id: payload.sub, email: payload["email"] as string, role: payload["role"] === "admin" ? "admin" : "user" };
  } catch {
    return null;
  }
}

export async function registerUser(input: { email: string; password: string }) {
  const db = await getMongoDb();
  const users = db.collection("users");
  const existing = await users.findOne({ email: input.email });
  if (existing?.["email_verified"] === true) return { success: false, error: "An account with this email already exists" } as const;

  const role: "admin" | "user" = input.email === process.env["OWNER_EMAIL"]?.trim().toLowerCase() ? "admin" : "user";
  let userId: ObjectId;
  if (existing) {
    userId = existing._id;
    const passwordHash = await bcrypt.hash(input.password, 12);
    await users.updateOne({ _id: existing._id }, { $set: { password_hash: passwordHash, role } });
  } else {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const result = await users.insertOne({ email: input.email, password_hash: passwordHash, role, email_verified: false, created_at: new Date() });
    userId = result.insertedId;
  }

  const sent = await issueVerification(db, userId, input.email);
  if (!sent) return { success: false, error: VERIFICATION_EMAIL_ERROR } as const;
  return { success: true, verificationSent: true, email: input.email } as const;
}

export async function loginUser(input: { email: string; password: string }) {
  const db = await getMongoDb();
  const record = await db.collection("users").findOne({ email: input.email });
  if (!record?.["password_hash"] || !(await bcrypt.compare(input.password, record["password_hash"]))) {
    return { success: false, error: "Invalid email or password" } as const;
  }
  if (record["email_verified"] !== true) {
    return { success: false, error: "Please verify your email before signing in", verificationRequired: true } as const;
  }
  const role: "admin" | "user" = record["role"] === "admin" ? "admin" : "user";
  const user = { id: record._id.toHexString(), email: record["email"] as string, role };
  const token = await signSession(user);
  return { success: true, user, token } as const;
}

export async function resendVerification(email: string) {
  const db = await getMongoDb();
  const user = await db.collection("users").findOne({ email });
  if (!user) return { success: false, error: "No account exists for this email" } as const;
  if (user["email_verified"] === true) return { success: false, error: "This email is already verified" } as const;
  const sent = await issueVerification(db, user._id, email);
  if (!sent) return { success: false, error: VERIFICATION_EMAIL_ERROR } as const;
  return { success: true } as const;
}

export async function confirmEmail(token: string) {
  const db = await getMongoDb();
  const hash = verificationTokenHash(token);
  const user = await db.collection("users").findOne({ email_verification_token_hash: hash });
  if (!user) return { success: false, error: "This verification link is invalid or has already been used" } as const;
  const expires = user["email_verification_expires_at"];
  if (!(expires instanceof Date) || expires.getTime() < Date.now()) return { success: false, error: "This verification link has expired. Request a new email." } as const;
  await db.collection("users").updateOne({ _id: user._id }, { $set: { email_verified: true, email_verified_at: new Date() }, $unset: { email_verification_token_hash: "", email_verification_expires_at: "" } });
  return { success: true, email: user["email"] as string } as const;
}
