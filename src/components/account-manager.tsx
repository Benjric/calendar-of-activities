"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";

import {
  approveRegistration,
  createAccount,
  discardRegistration,
  resetAccountPassword,
  setAccountActive,
  updateAccount,
} from "@/lib/account-actions";
import { ROLE_DESCRIPTION, ROLE_LABEL } from "@/lib/format";
import { LIMITS } from "@/lib/validation";

/**
 * The accounts screen.
 *
 * Every rule enforced here is enforced again in the Server Actions. Disabling a
 * control is a courtesy to the person using the screen — it is not what keeps
 * the last Administrator from deleting their own access.
 */

type Role = "ADMIN" | "PROGRAM_MANAGER" | "VIEWER";

export interface AccountRow {
  id: string;
  name: string | null;
  email: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  divisionId: string | null;
  personId: string | null;
  divisionLabel: string | null;
  personLabel: string | null;
}

/** A self-registration that has not entered its emailed code yet. */
export interface PendingRow {
  id: string;
  name: string | null;
  email: string;
  createdAt: string;
  lastSentAt: string | null;
}

interface Lookups {
  divisions: { id: string; name: string; acronym: string | null }[];
  people: { id: string; fullName: string; takenBy: string | null }[];
}

interface Props {
  accounts: AccountRow[];
  /** Sign-ups whose code may never have arrived; an Administrator can let them in. */
  signups: PendingRow[];
  lookups: Lookups;
  /** The signed-in Administrator, so the screen can mark and protect their row. */
  currentUserId: string;
}

const ROLES: Role[] = ["ADMIN", "PROGRAM_MANAGER", "VIEWER"];

/** How long a confirmation banner stays up, and how long it takes to fade. */
const NOTICE_MS = 5000;
const FADE_MS = 400;

const ROLE_STYLE: Record<Role, string> = {
  ADMIN: "border-primary/35 bg-primary/10 text-primary",
  PROGRAM_MANAGER:
    "border-[var(--status-conducted)]/35 bg-[var(--status-conducted-bg)] text-[var(--status-conducted)]",
  VIEWER: "border-[var(--grid-line)] bg-accent/50 text-muted-foreground",
};

const inputCls =
  "field-input";

function errorCls(hasError: boolean) {
  return hasError ? `${inputCls} border-[var(--conflict)]` : inputCls;
}

/** Blank form state for the "New account" panel. */
const EMPTY_FORM = {
  name: "",
  email: "",
  password: "",
  role: "VIEWER" as Role,
  divisionId: "",
  personId: "",
};

type Panel =
  | { kind: "none" }
  | { kind: "new" }
  | { kind: "edit"; id: string }
  | { kind: "password"; id: string };

export function AccountManager({ accounts, signups, lookups, currentUserId }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [panel, setPanel] = useState<Panel>({ kind: "none" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [noticeLeaving, setNoticeLeaving] = useState(false);

  const [form, setForm] = useState(EMPTY_FORM);
  const [password, setPassword] = useState("");

  /**
   * Confirmations are transient — the table underneath already shows the new
   * state, so a banner that sat there forever would just make stale claims
   * about edits the user has moved on from. It fades out shortly before it
   * unmounts, so it never vanishes mid-blink.
   *
   * Failures stay put. A refusal explains something the user has to act on,
   * and timing it out would hide the reason their change did not take.
   */
  useEffect(() => {
    if (!notice?.ok) return;

    const fade = setTimeout(() => setNoticeLeaving(true), NOTICE_MS - FADE_MS);
    const clear = setTimeout(() => setNotice(null), NOTICE_MS);

    return () => {
      clearTimeout(fade);
      clearTimeout(clear);
    };
  }, [notice]);

  const activeAdmins = accounts.filter((a) => a.role === "ADMIN" && a.isActive);
  const lastActiveAdminId =
    activeAdmins.length === 1 ? activeAdmins[0].id : null;

  /** Raising a banner also restarts its fade, so a new one is never born dim. */
  function showNotice(ok: boolean, text: string) {
    setNoticeLeaving(false);
    setNotice({ ok, text });
  }

  /*
    The fields are left as they are: the new-account panel collapses over about
    300ms, and clearing them now would blank the form mid-animation. Every way
    of opening a panel starts from a fresh or freshly filled form.
  */
  function closePanel() {
    setPanel({ kind: "none" });
    setErrors({});
  }

  /** The header button opens the panel, and closes it when pressed again. */
  function toggleNew() {
    if (panel.kind === "new") closePanel();
    else openNew();
  }

  const newOpen = panel.kind === "new";
  const nameRef = useRef<HTMLInputElement>(null);

  // Cursor into the name field as the panel opens; Escape closes any panel.
  useEffect(() => {
    if (!newOpen) return;
    const t = setTimeout(() => nameRef.current?.focus({ preventScroll: true }), 120);
    return () => clearTimeout(t);
  }, [newOpen]);

  useEffect(() => {
    if (panel.kind === "none") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [panel.kind]);

  function openNew() {
    setErrors({});
    setNotice(null);
    setForm(EMPTY_FORM);
    setPanel({ kind: "new" });
  }

  function openEdit(account: AccountRow) {
    setErrors({});
    setNotice(null);
    setForm({
      name: account.name ?? "",
      email: account.email,
      password: "",
      role: account.role,
      divisionId: account.divisionId ?? "",
      personId: account.personId ?? "",
    });
    setPanel({ kind: "edit", id: account.id });
  }

  function openPassword(account: AccountRow) {
    setErrors({});
    setNotice(null);
    setPassword("");
    setPanel({ kind: "password", id: account.id });
  }

  const set = (k: keyof typeof EMPTY_FORM, v: string) =>
    setForm((f) => ({ ...f, [k]: v }));

  function handleCreate() {
    setErrors({});
    startTransition(async () => {
      const r = await createAccount(form);
      if (r.ok) {
        closePanel();
        showNotice(true, r.message ?? "Account created.");
        router.refresh();
        return;
      }
      if (r.errors) setErrors(r.errors);
      if (r.message) showNotice(false, r.message);
    });
  }

  function handleUpdate(userId: string) {
    setErrors({});
    startTransition(async () => {
      const r = await updateAccount({
        userId,
        name: form.name,
        email: form.email,
        role: form.role,
        divisionId: form.divisionId,
        personId: form.personId,
      });
      if (r.ok) {
        closePanel();
        showNotice(true, r.message ?? "Account updated.");
        router.refresh();
        return;
      }
      if (r.errors) setErrors(r.errors);
      if (r.message) showNotice(false, r.message);
    });
  }

  function handleResetPassword(userId: string) {
    setErrors({});
    startTransition(async () => {
      const r = await resetAccountPassword({ userId, password });
      if (r.ok) {
        closePanel();
        showNotice(true, r.message ?? "Password set.");
        router.refresh();
        return;
      }
      if (r.errors) setErrors(r.errors);
      if (r.message) showNotice(false, r.message);
    });
  }

  function handleToggleActive(account: AccountRow) {
    setNotice(null);
    startTransition(async () => {
      const r = await setAccountActive({
        userId: account.id,
        isActive: !account.isActive,
      });
      showNotice(
        r.ok,
        r.message ?? (r.ok ? "Account updated." : "That did not work."),
      );
      if (r.ok) router.refresh();
    });
  }

  function handleSignup(signup: PendingRow, approve: boolean) {
    if (
      !approve &&
      !window.confirm(`Remove the sign-up for ${signup.email}? They can register again later.`)
    ) {
      return;
    }
    setNotice(null);
    startTransition(async () => {
      const r = approve
        ? await approveRegistration({ userId: signup.id })
        : await discardRegistration({ userId: signup.id });
      showNotice(r.ok, r.message ?? (r.ok ? "Done." : "That did not work."));
      if (r.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="anim-up text-[32px] leading-tight sm:text-[36px]">
            Accounts
          </h1>
          <p className="mt-2 max-w-prose text-sm text-muted-foreground">
            Who can sign in, and what each of them may do. Accounts are
            deactivated rather than deleted, so the record of who booked or
            changed an activity stays intact.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleNew}
          aria-expanded={newOpen}
          aria-controls="new-account-panel"
          className={`w-40 gap-1.5 max-sm:w-full rounded-lg px-3.5 py-2 text-sm font-medium ${
            newOpen ? "btn-ghost" : "btn-primary"
          }`}
        >
          {/* The plus turns into an ×, so the button reads as "close" while open. */}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.25"
            strokeLinecap="round"
            aria-hidden="true"
            className={`size-4 transition-transform duration-200 ease-out ${
              newOpen ? "rotate-45" : ""
            }`}
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          {newOpen ? "Close" : "New account"}
        </button>
      </div>

      {notice && (
        <p
          role="status"
          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-200 ${
            noticeLeaving
              ? "motion-safe:animate-out motion-safe:fade-out motion-safe:fill-mode-forwards motion-safe:duration-400"
              : ""
          } ${
            notice.ok
              ? "border-[var(--status-conducted)]/35 bg-[var(--status-conducted-bg)] text-[var(--status-conducted)]"
              : "border-[var(--conflict)]/35 bg-[var(--conflict-bg)] text-[var(--conflict)]"
          }`}
        >
          <span className="flex-1">{notice.text}</span>
          {/* An error worth reading should not time out from under the reader. */}
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="-my-1 rounded p-1 opacity-60 transition-opacity hover:opacity-100"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.25"
              strokeLinecap="round"
              aria-hidden="true"
              className="size-3.5"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </p>
      )}

      {/*
        Always mounted and animated by grid rows (0fr to 1fr), since content of
        unknown height can't be tweened with height. `inert` keeps the hidden
        fields out of the tab order and away from screen readers.
      */}
      <div
        id="new-account-panel"
        inert={!newOpen}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[var(--ease-out)] ${
          newOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <section aria-label="New account" className="surface relative overflow-hidden">
            <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1 bg-primary" />
            <div className="p-4 pl-5 sm:p-6 sm:pl-7">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
                >
                  <PersonPlusIcon />
                </span>
                <div>
                  <h2 className="text-base font-semibold">New account</h2>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    The password you set here is what you hand to the person.
                    They can sign in with it immediately.
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-5">
                <AccountFields
                  form={form}
                  set={set}
                  errors={errors}
                  lookups={lookups}
                  nameRef={nameRef}
                  showPassword
                />
                <PanelActions
                  pending={pending}
                  onCancel={closePanel}
                  onSubmit={handleCreate}
                  label="Create account"
                />
              </div>
            </div>
          </section>
        </div>
      </div>

      {signups.length > 0 && (
        <section
          aria-labelledby="pending-signups"
          className="surface border-[var(--status-planned)]/40 p-4"
        >
          <h2 id="pending-signups" className="text-sm font-semibold">
            Waiting for email verification ({signups.length})
          </h2>
          <p className="mt-1 max-w-prose text-[13px] text-muted-foreground">
            These people signed up but haven&apos;t entered their emailed code.
            If the code never reached them — office mail filters can hold it
            back — approve them here and they can sign in with the password
            they chose, as a Viewer.
          </p>
          <ul className="mt-3 divide-y divide-[var(--grid-line)]">
            {signups.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium [overflow-wrap:anywhere]">{s.name ?? "—"}</p>
                  <p className="font-mono text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                    {s.email}
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    Signed up {formatWhen(s.createdAt)}
                    {s.lastSentAt ? ` · last code sent ${formatWhen(s.lastSentAt)}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <RowButton onClick={() => handleSignup(s, false)} disabled={pending} destructive>
                    Remove
                  </RowButton>
                  <button
                    type="button"
                    onClick={() => handleSignup(s, true)}
                    disabled={pending}
                    className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 max-sm:min-h-10 max-sm:px-3 max-sm:text-[13px]"
                  >
                    Approve
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-[13px] text-muted-foreground">
        <span className="font-semibold text-foreground">{accounts.length}</span>{" "}
        {accounts.length === 1 ? "account" : "accounts"}
        {" · "}
        <span className="font-semibold text-foreground">{activeAdmins.length}</span>{" "}
        {activeAdmins.length === 1 ? "administrator" : "administrators"}
        {" · "}
        <span className="font-semibold text-foreground">
          {accounts.filter((a) => !a.isActive).length}
        </span>{" "}
        deactivated
      </p>

      <div className="surface overflow-x-auto">
        <table className="stack-rows w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-[var(--grid-line)] text-left">
              {["Name", "Email", "Role", "Division", "Employee record", "Status", ""].map(
                (h, i) => (
                  <th
                    key={h || `sp-${i}`}
                    className="px-3 py-2.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase"
                  >
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--grid-line)]">
            {accounts.map((a, i) => {
              const isSelf = a.id === currentUserId;
              const isLastAdmin = a.id === lastActiveAdminId;
              const editing = panel.kind === "edit" && panel.id === a.id;
              const resetting = panel.kind === "password" && panel.id === a.id;

              return (
                // The editor renders as a second row so it stays visually
                // attached to the account it edits.
                <Fragment key={a.id}>
                  <tr
                    className={`anim-up transition-colors hover:bg-accent/40 ${
                      a.isActive ? "" : "opacity-60"
                    }`}
                    style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                  >
                    <td data-label="" className="px-3 py-2.5 font-medium [overflow-wrap:anywhere]">
                      {a.name ?? "—"}
                      {isSelf && (
                        <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                          (you)
                        </span>
                      )}
                    </td>
                    <td data-label="Email" className="px-3 py-2.5 font-mono text-[13px] text-muted-foreground [overflow-wrap:anywhere]">
                      {a.email}
                    </td>
                    <td data-label="Role" className="px-3 py-2.5">
                      <span
                        title={ROLE_DESCRIPTION[a.role]}
                        className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${ROLE_STYLE[a.role]}`}
                      >
                        {ROLE_LABEL[a.role]}
                      </span>
                    </td>
                    <td data-label="Division" className="px-3 py-2.5 text-muted-foreground">
                      {a.divisionLabel ?? "—"}
                    </td>
                    <td data-label="Employee" className="px-3 py-2.5 text-muted-foreground">
                      {a.personLabel ?? "—"}
                    </td>
                    <td data-label="Status" className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 text-[13px] ${
                          a.isActive
                            ? "text-[var(--status-conducted)]"
                            : "text-muted-foreground"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`size-1.5 rounded-full ${
                            a.isActive
                              ? "bg-[var(--status-conducted)]"
                              : "bg-muted-foreground"
                          }`}
                        />
                        {a.isActive ? "Active" : "Deactivated"}
                      </span>
                    </td>
                    <td data-label="" className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end sm:whitespace-nowrap">
                        <RowButton onClick={() => openEdit(a)} disabled={pending}>
                          Edit
                        </RowButton>
                        <RowButton
                          onClick={() => openPassword(a)}
                          disabled={pending}
                        >
                          Reset password
                        </RowButton>
                        <RowButton
                          onClick={() => handleToggleActive(a)}
                          disabled={pending || isSelf || (a.isActive && isLastAdmin)}
                          destructive={a.isActive}
                          title={
                            isSelf
                              ? "You cannot deactivate your own account"
                              : a.isActive && isLastAdmin
                                ? "This is the last active Administrator"
                                : undefined
                          }
                        >
                          {a.isActive ? "Deactivate" : "Reactivate"}
                        </RowButton>
                      </div>
                    </td>
                  </tr>

                  {editing && (
                    <tr>
                      <td colSpan={7} className="bg-accent/30 px-3 py-4">
                        <div className="anim-open">
                        <h3 className="text-sm font-semibold">
                          Edit {a.name ?? a.email}
                        </h3>
                        <div className="mt-3 space-y-4">
                          <AccountFields
                            form={form}
                            set={set}
                            errors={errors}
                            lookups={lookups}
                            currentPersonId={a.personId}
                            roleLocked={isSelf}
                            roleLockReason={
                              isSelf
                                ? "You cannot change your own role. Ask another Administrator."
                                : undefined
                            }
                          />
                          <PanelActions
                            pending={pending}
                            onCancel={closePanel}
                            onSubmit={() => handleUpdate(a.id)}
                            label="Save changes"
                          />
                        </div>
                        </div>
                      </td>
                    </tr>
                  )}

                  {resetting && (
                    <tr>
                      <td colSpan={7} className="bg-accent/30 px-3 py-4">
                        <div className="anim-open">
                        <h3 className="text-sm font-semibold">
                          Set a new password for {a.name ?? a.email}
                        </h3>
                        <p className="mt-1 text-[13px] text-muted-foreground">
                          The old password stops working the moment this is
                          saved. Any session they have open ends on its next
                          request.
                        </p>
                        <div className="mt-3 max-w-sm space-y-4">
                          <label className="block">
                            <span className="mb-1.5 block text-sm font-medium">
                              New password
                            </span>
                            <input
                              type="text"
                              value={password} maxLength={LIMITS.password}
                              autoComplete="off"
                              onChange={(e) => setPassword(e.currentTarget.value)}
                              className={errorCls(Boolean(errors.password))}
                            />
                            <FieldError message={errors.password} />
                            <span className="mt-1 block text-[12px] text-muted-foreground">
                              Shown in plain text so you can read it out.
                            </span>
                          </label>
                          <PanelActions
                            pending={pending}
                            onCancel={closePanel}
                            onSubmit={() => handleResetPassword(a.id)}
                            label="Set password"
                          />
                        </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AccountFields({
  form,
  set,
  errors,
  lookups,
  showPassword,
  currentPersonId,
  roleLocked,
  roleLockReason,
  nameRef,
}: {
  nameRef?: React.Ref<HTMLInputElement>;
  form: typeof EMPTY_FORM;
  set: (k: keyof typeof EMPTY_FORM, v: string) => void;
  errors: Record<string, string>;
  lookups: Lookups;
  showPassword?: boolean;
  /** The person this account already links to, which stays selectable. */
  currentPersonId?: string | null;
  roleLocked?: boolean;
  roleLockReason?: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">
          Name<span className="ml-0.5 text-[var(--conflict)]">*</span>
        </span>
        <input
          ref={nameRef}
          type="text"
          value={form.name} maxLength={LIMITS.personName}
          onChange={(e) => set("name", e.currentTarget.value)}
          className={errorCls(Boolean(errors.name))}
        />
        <FieldError message={errors.name} />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">
          Email<span className="ml-0.5 text-[var(--conflict)]">*</span>
        </span>
        <input
          type="email"
          value={form.email} maxLength={LIMITS.email}
          autoComplete="off"
          onChange={(e) => set("email", e.currentTarget.value)}
          className={errorCls(Boolean(errors.email))}
        />
        <FieldError message={errors.email} />
      </label>

      {showPassword && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium">
            Password<span className="ml-0.5 text-[var(--conflict)]">*</span>
          </span>
          <input
            type="text"
            value={form.password} maxLength={LIMITS.password}
            autoComplete="off"
            onChange={(e) => set("password", e.currentTarget.value)}
            className={errorCls(Boolean(errors.password))}
          />
          <FieldError message={errors.password} />
          <span className="mt-1 block text-[12px] text-muted-foreground">
            At least 8 characters.
          </span>
        </label>
      )}

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Role</span>
        <select
          value={form.role}
          disabled={roleLocked}
          onChange={(e) => set("role", e.currentTarget.value)}
          className={`${errorCls(Boolean(errors.role))} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
        <FieldError message={errors.role} />
        <span className="mt-1 block text-[12px] text-muted-foreground">
          {roleLockReason ?? ROLE_DESCRIPTION[form.role]}
        </span>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Division</span>
        <select
          value={form.divisionId}
          onChange={(e) => set("divisionId", e.currentTarget.value)}
          className={inputCls}
        >
          <option value="">— None —</option>
          {lookups.divisions.map((d) => (
            <option key={d.id} value={d.id}>
              {d.acronym ? `${d.acronym} — ${d.name}` : d.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">Employee record</span>
        <select
          value={form.personId}
          onChange={(e) => set("personId", e.currentTarget.value)}
          className={errorCls(Boolean(errors.personId))}
        >
          <option value="">— Not linked —</option>
          {lookups.people.map((p) => {
            // One person, one login. A record already claimed by a different
            // account is shown but cannot be picked.
            const taken = p.takenBy !== null && p.id !== currentPersonId;
            return (
              <option key={p.id} value={p.id} disabled={taken}>
                {p.fullName}
                {taken ? " (has an account)" : ""}
              </option>
            );
          })}
        </select>
        <FieldError message={errors.personId} />
        <span className="mt-1 block text-[12px] text-muted-foreground">
          Links this login to the employee it belongs to.
        </span>
      </label>
    </div>
  );
}

function PersonPlusIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
    >
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M19 8v6M16 11h6" />
    </svg>
  );
}

/** "12 Dec, 11:46 AM" in Manila time, where the office is. */
function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-PH", {
    timeZone: "Asia/Manila",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span className="mt-1 block text-[12px] text-[var(--conflict)]">
      {message}
    </span>
  );
}

function PanelActions({
  pending,
  onCancel,
  onSubmit,
  label,
}: {
  pending: boolean;
  onCancel: () => void;
  onSubmit: () => void;
  label: string;
}) {
  return (
    <div className="flex items-center justify-end gap-2 border-t border-[var(--grid-line)] pt-4 max-sm:[&>button]:flex-1 sm:col-span-2">
      <button type="button" onClick={onCancel} className="btn-ghost rounded-lg px-3.5 py-2 text-sm font-medium">
        Cancel
      </button>
      <button
        type="button"
        onClick={onSubmit}
        disabled={pending}
        className="btn-primary rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
      >
        {pending ? "Saving…" : label}
      </button>
    </div>
  );
}

function RowButton({
  children,
  onClick,
  disabled,
  destructive,
  title,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`rounded-md border px-2 py-1 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 max-sm:min-h-10 max-sm:px-3 max-sm:text-[13px] ${
        destructive
          ? "border-[var(--conflict)]/35 text-[var(--conflict)] hover:bg-[var(--conflict-bg)]"
          : "border-[var(--grid-line)] text-muted-foreground hover:bg-accent hover:text-foreground"
      }`}
    >
      {children}
    </button>
  );
}
