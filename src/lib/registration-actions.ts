"use server";

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import { hash } from "bcryptjs";

import { prisma } from "@/lib/db";
import { sendVerificationCode } from "@/lib/mail";
import {
  registerSchema,
  resendCodeSchema,
  verifyCodeSchema,
} from "@/lib/validation";

/**
 * Self-registration with an emailed code.
 *
 * Anyone can call these — they are reachable by direct POST with no session —
 * so they are written to give nothing away and to resist guessing:
 *   - The code is stored only as an HMAC keyed with AUTH_SECRET, never in the
 *     clear, and compared in constant time.
 *   - Each code allows MAX_ATTEMPTS wrong guesses, then a new one must be
 *     requested. New codes are rate-limited by RESEND_COOLDOWN_MS.
 *   - Verify and resend answer the same way for an unknown address as for a
 *     real one, so they cannot be used to find out who has an account.
 *
 * A registered account is a Viewer (the schema default). It cannot sign in
 * until the code is entered — `authorize` in `src/auth.ts` checks
 * `emailVerified`.
 */

export interface RegistrationResult {
  ok: boolean;
  errors?: Record<string, string>;
  message?: string;
}

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60_000;
/** Matches account-actions.ts and the seed, so all logins hash alike. */
const BCRYPT_ROUNDS = 10;

const INVALID_CODE = "That code is incorrect or has expired.";

function fieldErrors(error: {
  issues: { path: PropertyKey[]; message: string }[];
}) {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    out[key] ??= issue.message;
  }
  return out;
}

function hashCode(code: string): string {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set.");
  return createHmac("sha256", secret).update(code).digest("hex");
}

function codesMatch(code: string, storedHash: string): boolean {
  const a = Buffer.from(hashCode(code), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Creates (or replaces) the user's code and emails it. */
async function issueCode(user: { id: string; email: string; name: string | null }) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const now = new Date();
  const data = {
    codeHash: hashCode(code),
    expiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * 60_000),
    attempts: 0,
    lastSentAt: now,
  };

  await prisma.emailVerificationCode.upsert({
    where: { userId: user.id },
    create: { userId: user.id, ...data },
    update: data,
  });

  await sendVerificationCode(user.email, user.name ?? "there", code, CODE_TTL_MINUTES);
}

/**
 * Site-wide ceiling on codes emailed per hour. The per-address cooldown stops
 * one inbox being flooded; this stops a script signing up many addresses and
 * burning the Gmail account's daily sending quota, which would lock real
 * people out of registering. Codes are deleted once used, so genuine sign-ups
 * free their slot; abandoned ones do not.
 */
const MAX_CODES_PER_HOUR = 30;

async function sendingQuotaReached(): Promise<boolean> {
  const recent = await prisma.emailVerificationCode.count({
    where: { lastSentAt: { gte: new Date(Date.now() - 60 * 60_000) } },
  });
  return recent >= MAX_CODES_PER_HOUR;
}

async function issueCodeSafely(
  user: { id: string; email: string; name: string | null },
): Promise<RegistrationResult | null> {
  if (await sendingQuotaReached()) {
    return {
      ok: false,
      message:
        "Too many sign-ups in the last hour. Please try again later, or ask your administrator for an account.",
    };
  }
  try {
    await issueCode(user);
    return null;
  } catch (e) {
    console.error("Failed to send verification code", e);
    // Only a refusal at the recipient step is about the address that was
    // typed. Anything else — the mail account's login rejected (EAUTH), the
    // server unreachable — is on our side, and telling the person to check
    // their email would send them hunting for a typo that isn't there.
    const err = e as { command?: string; responseCode?: number };
    const addressRejected =
      err.command === "RCPT TO" && (err.responseCode ?? 0) >= 500;
    return {
      ok: false,
      message: addressRejected
        ? "We couldn't send the code to that address. Check the email and try again."
        : "Sign-up emails aren't being sent right now. Please try again later, or ask your administrator to create your account.",
    };
  }
}

function inCooldown(lastSentAt: Date | undefined | null) {
  return lastSentAt != null && Date.now() - lastSentAt.getTime() < RESEND_COOLDOWN_MS;
}

export async function registerAccount(raw: unknown): Promise<RegistrationResult> {
  const parsed = registerSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

  const { name, email, password } = parsed.data;

  const existing = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      emailVerified: true,
      verificationCode: { select: { lastSentAt: true } },
    },
  });

  if (existing?.emailVerified) {
    return {
      ok: false,
      errors: { email: "That email already has an account. Sign in instead." },
    };
  }

  const passwordHash = await hash(password, BCRYPT_ROUNDS);

  let user: { id: string; email: string; name: string | null };
  if (existing) {
    // Registered before but never verified. Let them start over: whoever
    // finishes still has to read the code from that mailbox.
    user = await prisma.user.update({
      where: { id: existing.id },
      data: { name, passwordHash },
      select: { id: true, email: true, name: true },
    });

    if (inCooldown(existing.verificationCode?.lastSentAt)) {
      return {
        ok: true,
        message: `A code was sent to ${email} moments ago. Check your inbox.`,
      };
    }
  } else {
    try {
      user = await prisma.user.create({
        data: { name, email, passwordHash, role: "VIEWER", isActive: true },
        select: { id: true, email: true, name: true },
      });
    } catch (e) {
      // Two submissions racing for the same address.
      if ((e as { code?: string })?.code === "P2002") {
        return { ok: false, errors: { email: "That email already has an account." } };
      }
      throw e;
    }
  }

  const failure = await issueCodeSafely(user);
  if (failure) return failure;

  return { ok: true, message: `We sent a 6-digit code to ${email}.` };
}

export async function verifyEmailCode(raw: unknown): Promise<RegistrationResult> {
  const parsed = verifyCodeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

  const { email, code } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      emailVerified: true,
      verificationCode: true,
    },
  });

  if (user?.emailVerified) {
    return { ok: true, message: "Your email is already verified. You can sign in." };
  }

  const record = user?.verificationCode;
  if (!user || !record) return { ok: false, errors: { code: INVALID_CODE } };

  if (record.attempts >= MAX_ATTEMPTS) {
    return {
      ok: false,
      errors: { code: "Too many wrong attempts. Request a new code." },
    };
  }

  if (record.expiresAt.getTime() < Date.now()) {
    return { ok: false, errors: { code: "That code has expired. Request a new code." } };
  }

  if (!codesMatch(code, record.codeHash)) {
    await prisma.emailVerificationCode.update({
      where: { id: record.id },
      data: { attempts: { increment: 1 } },
    });
    const left = MAX_ATTEMPTS - record.attempts - 1;
    return {
      ok: false,
      errors: {
        code:
          left > 0
            ? `${INVALID_CODE} ${left} ${left === 1 ? "try" : "tries"} left.`
            : "Too many wrong attempts. Request a new code.",
      },
    };
  }

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } }),
    prisma.emailVerificationCode.delete({ where: { id: record.id } }),
  ]);

  return { ok: true, message: "Email verified." };
}

export async function resendVerificationCode(raw: unknown): Promise<RegistrationResult> {
  const parsed = resendCodeSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

  const { email } = parsed.data;
  const sent: RegistrationResult = {
    ok: true,
    message: `If ${email} is waiting for verification, a new code is on its way.`,
  };

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      emailVerified: true,
      verificationCode: { select: { lastSentAt: true } },
    },
  });

  // Unknown or already-verified addresses get the same answer as real ones.
  if (!user || user.emailVerified) return sent;

  if (inCooldown(user.verificationCode?.lastSentAt)) {
    return { ok: false, message: "Please wait a minute before requesting another code." };
  }

  const failure = await issueCodeSafely(user);
  return failure ?? sent;
}
