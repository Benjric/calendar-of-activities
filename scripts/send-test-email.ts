import { createRequire } from "node:module";

import "dotenv/config";

/**
 * Sends one sample verification email, to check the SMTP settings in .env.
 *
 *   npm run mail:test -- you@example.com
 *
 * Gmail's common failures, and what they mean:
 *   535 / "Username and Password not accepted" → SMTP_PASS is not an App
 *     Password (or has spaces), or SMTP_USER is a different account.
 *   ETIMEDOUT / ECONNREFUSED → the network blocks port 465; try SMTP_PORT=587.
 */
const req = createRequire(import.meta.url);
req.cache[req.resolve("server-only")] = {
  id: "server-only",
  filename: "server-only",
  loaded: true,
  exports: {},
} as unknown as NodeJS.Module;

async function main() {
  const to = process.argv[2];
  if (!to) {
    console.error("Usage: npm run mail:test -- you@example.com");
    process.exit(1);
  }
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    console.error("SMTP_USER and SMTP_PASS are empty in .env — fill them in first.");
    process.exit(1);
  }

  const { sendVerificationCode } = await import("@/lib/mail");
  await sendVerificationCode(to, "there", "123456", 10);
  console.log(`Sent a sample code (123456) from ${process.env.SMTP_USER} to ${to}. Check the inbox and spam folder.`);
}

main().catch((e) => {
  console.error("Sending failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
