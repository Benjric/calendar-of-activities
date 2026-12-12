"use client";

import { signIn } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import {
  registerAccount,
  resendVerificationCode,
  verifyEmailCode,
} from "@/lib/registration-actions";
import { LIMITS } from "@/lib/validation";

const RESEND_SECONDS = 60;

type Step = "details" | "verify";

/**
 * Two steps on one page: the account details, then the emailed code. When the
 * person goes straight through, the password is still in memory after the
 * code is accepted, so they are signed in without typing it again. Arriving
 * at the verify step from a link (no password held) ends at the sign-in page.
 */
export function RegisterForm({
  initialStep,
  initialEmail,
}: {
  initialStep: Step;
  initialEmail: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [step, setStep] = useState<Step>(initialStep);

  const [name, setName] = useState("");
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [code, setCode] = useState("");

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /* Re-keys the alert, so a second failure shakes it again. */
  const [attempt, setAttempt] = useState(0);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  function fail(message: string | undefined, fieldErrs?: Record<string, string>) {
    setErrors(fieldErrs ?? {});
    setError(message ?? null);
    setAttempt((n) => n + 1);
  }

  function submitDetails(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    startTransition(async () => {
      const res = await registerAccount({ name, email, password, confirmPassword });
      if (!res.ok) return fail(res.message, res.errors);

      setErrors({});
      setNotice(res.message ?? null);
      setCode("");
      setCooldown(RESEND_SECONDS);
      setStep("verify");
    });
  }

  function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    startTransition(async () => {
      const res = await verifyEmailCode({ email, code });
      if (!res.ok) return fail(res.message, res.errors);

      if (password) {
        const signedIn = await signIn("credentials", {
          email,
          password,
          redirect: false,
        });
        if (!signedIn?.error) {
          router.push("/calendar");
          router.refresh();
          return;
        }
      }
      router.push(`/sign-in?verified=1&email=${encodeURIComponent(email)}`);
    });
  }

  function resend() {
    setError(null);
    setNotice(null);

    startTransition(async () => {
      const res = await resendVerificationCode({ email });
      if (!res.ok) return fail(res.message, res.errors);
      setErrors({});
      setNotice(res.message ?? null);
      setCode("");
      setCooldown(RESEND_SECONDS);
    });
  }

  const alert = error && (
    <p
      key={attempt}
      role="alert"
      className="anim-alert rounded-[10px] border border-[var(--conflict-border)] bg-[var(--conflict-bg)] px-3.5 py-3 text-[15px] text-[var(--conflict-text)]"
    >
      {error}
    </p>
  );

  const info = notice && (
    <p
      role="status"
      className="rounded-[10px] border border-[var(--status-conducted-border)] bg-[var(--status-conducted-bg)] px-3.5 py-3 text-[15px] text-[var(--status-conducted)]"
    >
      {notice}
    </p>
  );

  if (step === "verify") {
    return (
      <form onSubmit={submitCode} className="flex flex-col gap-[18px]">
        {alert}
        {info}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="verify-email" className="text-[15px] font-semibold">
            Email
          </label>
          <input
            id="verify-email"
            type="email"
            required
            autoComplete="email"
            readOnly={Boolean(password)}
            value={email} maxLength={LIMITS.email}
            onChange={(e) => setEmail(e.currentTarget.value)}
            className="field-input h-[50px] rounded-xl px-3.5 text-base read-only:text-muted-foreground"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="code" className="text-[15px] font-semibold">
            Verification code
          </label>
          <input
            id="code"
            type="text"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            maxLength={6}
            placeholder="123456"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, "").slice(0, 6))}
            aria-invalid={Boolean(errors.code)}
            aria-describedby={errors.code ? "code-error" : "code-hint"}
            className="field-input h-[56px] rounded-xl px-3.5 text-center text-[26px] font-semibold tracking-[0.5em] tabular-nums"
          />
          {errors.code ? (
            <p id="code-error" className="text-sm text-[var(--conflict-text)]">
              {errors.code}
            </p>
          ) : (
            <p id="code-hint" className="text-sm text-muted-foreground">
              Check your inbox (and spam folder) for a 6-digit code. It expires in 10 minutes.
              Not arriving? Your administrator can approve your sign-up from Accounts.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={pending || code.length !== 6}
          aria-busy={pending}
          className="btn-primary mt-2.5 min-h-[52px] rounded-xl text-[17px]"
        >
          {pending && (
            <span
              aria-hidden="true"
              className="anim-spin size-[18px] rounded-full border-[2.5px] border-white/35 border-t-white"
            />
          )}
          {pending ? "Checking…" : "Verify and continue"}
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[15px]">
          <button
            type="button"
            onClick={resend}
            disabled={pending || cooldown > 0 || !email}
            className="font-semibold text-primary hover:text-[var(--primary-hover)] disabled:cursor-not-allowed disabled:text-muted-foreground"
          >
            {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
          </button>
          <button
            type="button"
            onClick={() => {
              setStep("details");
              setError(null);
              setNotice(null);
              setErrors({});
            }}
            className="font-semibold text-muted-foreground hover:text-foreground"
          >
            Use a different email
          </button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={submitDetails} className="flex flex-col gap-[18px]">
      {alert}

      <Field id="name" label="Full name" error={errors.name}>
        <input
          id="name"
          type="text"
          required
          autoComplete="name"
          placeholder="Juan Dela Cruz"
          value={name} maxLength={LIMITS.personName}
          onChange={(e) => setName(e.currentTarget.value)}
          aria-invalid={Boolean(errors.name)}
          className="field-input h-[50px] rounded-xl px-3.5 text-base"
        />
      </Field>

      <Field id="email" label="Email" error={errors.email}>
        <input
          id="email"
          type="email"
          required
          autoComplete="email"
          placeholder="you@example.gov.ph"
          value={email} maxLength={LIMITS.email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          aria-invalid={Boolean(errors.email)}
          className="field-input h-[50px] rounded-xl px-3.5 text-base"
        />
      </Field>

      <Field id="password" label="Password" error={errors.password} hint="At least 8 characters.">
        <div className="field-shell flex h-[50px] items-center gap-1.5 rounded-xl border border-[var(--input)] bg-card pr-1 pl-3.5">
          <input
            id="password"
            type={show ? "text" : "password"}
            required
            minLength={8}
            autoComplete="new-password"
            value={password} maxLength={LIMITS.password}
            onChange={(e) => setPassword(e.currentTarget.value)}
            aria-invalid={Boolean(errors.password)}
            className="min-w-0 flex-1 border-0 bg-transparent text-base outline-none"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            aria-label={show ? "Hide password" : "Show password"}
            aria-pressed={show}
            className="press grid size-[42px] place-items-center rounded-[9px] text-muted-foreground transition-colors hover:bg-accent"
          >
            {show ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-[19px]">
                <path d="M3 3l18 18" />
                <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                <path d="M9.9 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-[19px]">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            )}
          </button>
        </div>
      </Field>

      <Field id="confirmPassword" label="Confirm password" error={errors.confirmPassword}>
        <input
          id="confirmPassword"
          type={show ? "text" : "password"}
          required
          autoComplete="new-password"
          value={confirmPassword} maxLength={LIMITS.password}
          onChange={(e) => setConfirmPassword(e.currentTarget.value)}
          aria-invalid={Boolean(errors.confirmPassword)}
          className="field-input h-[50px] rounded-xl px-3.5 text-base"
        />
      </Field>

      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        className="btn-primary mt-2.5 min-h-[52px] rounded-xl text-[17px]"
      >
        {pending && (
          <span
            aria-hidden="true"
            className="anim-spin size-[18px] rounded-full border-[2.5px] border-white/35 border-t-white"
          />
        )}
        {pending ? "Sending code…" : "Create account"}
      </button>

      <p className="text-center text-[15px] text-muted-foreground">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-semibold text-primary hover:text-[var(--primary-hover)]">
          Sign in
        </Link>
      </p>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-sm text-[var(--conflict-text)]">{error}</p>
      ) : (
        hint && <p className="text-sm text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}
