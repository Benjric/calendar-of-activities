import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthBrandPanel } from "@/components/auth-brand-panel";
import { SignInForm } from "@/components/sign-in-form";
import { getCurrentUser } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const user = await getCurrentUser();
  if (user) redirect("/calendar");

  const params = await searchParams;
  const callbackUrl =
    typeof params.callbackUrl === "string" ? params.callbackUrl : "/calendar";
  const justVerified = params.verified === "1";
  const presetEmail = typeof params.email === "string" ? params.email : "";

  return (
    <div className="flex min-h-screen flex-1 flex-wrap bg-card">
      <AuthBrandPanel />

      {/* Form panel */}
      <main className="flex min-w-0 flex-[1_1_440px] items-center justify-center px-6 py-10 sm:px-12">
        <div
          className="anim-up flex w-full max-w-[400px] flex-col gap-7"
          style={{ animationDelay: "0.05s" }}
        >
          <span
            aria-hidden="true"
            className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground lg:hidden"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-5">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 10h18M8 3v4M16 3v4" />
            </svg>
          </span>

          <div className="flex flex-col gap-2">
            <h1 className="text-[34px] leading-none">Sign in</h1>
            <p className="text-base text-muted-foreground">
              Use your registered email, or the account from your administrator.
            </p>
          </div>

          {justVerified && (
            <p
              role="status"
              className="rounded-[10px] border border-[var(--status-conducted-border)] bg-[var(--status-conducted-bg)] px-3.5 py-3 text-[15px] text-[var(--status-conducted)]"
            >
              Email verified. Sign in to continue.
            </p>
          )}

          <SignInForm callbackUrl={callbackUrl} initialEmail={presetEmail} />

          <p className="text-center text-[15px] text-muted-foreground">
            No account yet?{" "}
            <Link
              href="/register"
              className="font-semibold text-primary hover:text-[var(--primary-hover)]"
            >
              Create one
            </Link>
          </p>

          <Link
            href="/"
            className="self-center text-[15px] font-semibold text-primary hover:text-[var(--primary-hover)]"
          >
            ← Back to home
          </Link>

          {process.env.NODE_ENV !== "production" && (
            <div className="rounded-xl border border-dashed border-[var(--input)] p-3.5">
              <p className="eyebrow">Development accounts</p>
              <dl className="mt-2 space-y-1.5 text-xs tabular-nums">
                {[
                  ["Program Manager", "manager@example.gov.ph", "manager1234"],
                  ["Viewer", "viewer@example.gov.ph", "viewer1234"],
                  ["Administrator", "admin@example.gov.ph", "admin1234"],
                ].map(([role, email, pw]) => (
                  <div key={email} className="flex flex-wrap items-baseline gap-x-2">
                    <dt className="w-[108px] shrink-0 text-muted-foreground">{role}</dt>
                    <dd className="text-[var(--body-muted)]">
                      {email} · {pw}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="mt-2.5 border-t border-[var(--grid-line)] pt-2 text-xs text-muted-foreground">
                Shown only in development. Change these before the system is used.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
