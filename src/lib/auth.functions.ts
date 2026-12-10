import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

// Server-only helpers live in ./auth.server; they are loaded inside handlers so mongodb/bcrypt/jose never reach the client bundle.
export type SessionUser = { id: string; email: string; role: "admin" | "user" };

const credentialsSchema = z.object({
  email: z.string().email().transform((value) => value.trim().toLowerCase()),
  password: z.string().min(8).max(128),
});

export const signUp = createServerFn({ method: "POST" })
  .validator((input) => credentialsSchema.parse(input))
  .handler(async ({ data }) => (await import("./auth.server")).registerUser(data));

export const signIn = createServerFn({ method: "POST" })
  .validator((input) => credentialsSchema.parse(input))
  .handler(async ({ data }) => (await import("./auth.server")).loginUser(data));

export const resendVerificationEmail = createServerFn({ method: "POST" })
  .validator((input) => z.object({ email: z.string().email().transform((value) => value.trim().toLowerCase()) }).parse(input))
  .handler(async ({ data }) => (await import("./auth.server")).resendVerification(data.email));

export const verifyEmail = createServerFn({ method: "POST" })
  .validator((input) => z.object({ token: z.string().min(20).max(200) }).parse(input))
  .handler(async ({ data }) => (await import("./auth.server")).confirmEmail(data.token));

export const getSession = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ token: z.string().nullable().optional() }).parse(input))
  .handler(async ({ data }) => (await import("./auth.server")).verifySessionToken(data.token));

export const signOut = createServerFn({ method: "POST" }).handler(async () => ({ success: true } as const));
