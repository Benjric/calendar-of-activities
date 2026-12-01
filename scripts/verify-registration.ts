import { createRequire } from "node:module";

import "dotenv/config";

/**
 * Self-registration checks against the real database.
 *
 * Runs the Server Functions directly. SMTP must be unset so mail.ts prints the
 * code to the console in development; this script captures it from there. The
 * throwaway account it creates is deleted at the end.
 */
const req = createRequire(import.meta.url);
req.cache[req.resolve("server-only")] = {
  id: "server-only",
  filename: "server-only",
  loaded: true,
  exports: {},
} as unknown as NodeJS.Module;

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${label}${ok ? "" : `\n        expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`,
  );
}

/** Captures the code mail.ts prints in development. */
let lastCode: string | null = null;
const realInfo = console.info;
console.info = (...args: unknown[]) => {
  const m = String(args[0]).match(/Verification code: (\d{6})/);
  if (m) lastCode = m[1];
  else realInfo(...args);
};

async function main() {
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    console.log("SMTP is configured; unset SMTP_USER/SMTP_PASS to run this check.");
    process.exit(1);
  }

  const { prisma } = await import("@/lib/db");
  const { registerAccount, verifyEmailCode, resendVerificationCode } = await import(
    "@/lib/registration-actions"
  );

  const email = `reg-check-${Date.now()}@example.test`;
  const password = "registered123";

  try {
    console.log("\n=== Registration ===");
    const bad = await registerAccount({ name: "R", email: "nope", password: "short", confirmPassword: "x" });
    check("invalid input is refused", Object.keys(bad.errors ?? {}).sort(), [
      "confirmPassword",
      "email",
      "name",
      "password",
    ]);

    const taken = await registerAccount({
      name: "Someone",
      email: "admin@example.gov.ph",
      password,
      confirmPassword: password,
    });
    check("an existing verified email is refused", Boolean(taken.errors?.email), true);

    const reg = await registerAccount({
      name: "Registration Check",
      email: email.toUpperCase(),
      password,
      confirmPassword: password,
    });
    check("registration succeeds", reg.ok, true);
    check("a code was sent", lastCode !== null, true);

    const user = await prisma.user.findUnique({ where: { email } });
    check("email is stored lower-cased", user?.email, email);
    check("new account is a Viewer", user?.role, "VIEWER");
    check("new account is not yet verified", user?.emailVerified, null);

    const stored = await prisma.emailVerificationCode.findUnique({ where: { userId: user!.id } });
    check("code is stored hashed, not in the clear", stored?.codeHash !== lastCode, true);

    console.log("\n=== Resend ===");
    const tooSoon = await resendVerificationCode({ email });
    check("resend within a minute is refused", tooSoon.ok, false);
    const unknown = await resendVerificationCode({ email: "nobody-here@example.test" });
    check("unknown email gets the same success answer", unknown.ok, true);

    console.log("\n=== Verification ===");
    const realCode = lastCode!;
    const wrong = realCode === "000000" ? "111111" : "000000";
    const w1 = await verifyEmailCode({ email, code: wrong });
    check("wrong code is refused", w1.ok, false);
    check("wrong code reports tries left", /4 tries left/.test(w1.errors?.code ?? ""), true);

    for (let i = 0; i < 4; i++) await verifyEmailCode({ email, code: wrong });
    const locked = await verifyEmailCode({ email, code: realCode });
    check("after 5 wrong tries even the right code is refused", locked.ok, false);

    // Skip the cooldown so a fresh code can be issued.
    await prisma.emailVerificationCode.update({
      where: { userId: user!.id },
      data: { lastSentAt: new Date(0) },
    });
    lastCode = null;
    const again = await resendVerificationCode({ email });
    check("resend after cooldown succeeds", again.ok, true);
    check("a new code was sent", lastCode !== null, true);

    await prisma.emailVerificationCode.update({
      where: { userId: user!.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await verifyEmailCode({ email, code: lastCode! });
    check("an expired code is refused", expired.ok, false);
    await prisma.emailVerificationCode.update({
      where: { userId: user!.id },
      data: { expiresAt: new Date(Date.now() + 600_000) },
    });

    const ok = await verifyEmailCode({ email, code: lastCode! });
    check("the right code verifies", ok.ok, true);
    const after = await prisma.user.findUnique({
      where: { email },
      select: { emailVerified: true, verificationCode: true },
    });
    check("emailVerified is set", after?.emailVerified instanceof Date, true);
    check("the used code is deleted", after?.verificationCode, null);

    const reReg = await registerAccount({ name: "X Y", email, password, confirmPassword: password });
    check("registering a verified email again is refused", reReg.ok, false);
  } finally {
    await prisma.user.deleteMany({ where: { email } });
    await prisma.$disconnect();
  }

  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
