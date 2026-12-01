import Link from "next/link";
import { redirect } from "next/navigation";

import { AuthBrandPanel } from "@/components/auth-brand-panel";
import { RegisterForm } from "@/components/register-form";
import { getCurrentUser } from "@/lib/authz";

export const dynamic = "force-dynamic";

/**
 * Self-registration. `?step=verify&email=…` opens straight on the code step,
 * for someone who registered earlier and is coming back from the sign-in page.
 */
export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const user = await getCurrentUser();
  if (user) redirect("/calendar");

  const params = await searchParams;
  const initialStep = params.step === "verify" ? "verify" : "details";
  const initialEmail = typeof params.email === "string" ? params.email : "";

  return (
    <div className="flex min-h-screen flex-1 flex-wrap bg-card">
      <AuthBrandPanel />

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
            <h1 className="text-[34px] leading-none">
              {initialStep === "verify" ? "Verify your email" : "Create an account"}
            </h1>
            <p className="text-base text-muted-foreground">
              Use an email you can open now. We&apos;ll send a 6-digit code to confirm it.
            </p>
          </div>

          <RegisterForm initialStep={initialStep} initialEmail={initialEmail} />

          <Link
            href="/"
            className="self-center text-[15px] font-semibold text-primary hover:text-[var(--primary-hover)]"
          >
            ← Back to home
          </Link>
        </div>
      </main>
    </div>
  );
}
