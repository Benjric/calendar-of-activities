"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";

import {
  createVenue,
  deleteVenue,
  updateVenue,
} from "@/lib/venue-actions";
import { cleanFreeText, LIMITS } from "@/lib/validation";

/**
 * The venues screen. The Server Actions repeat every rule enforced here.
 */

export interface VenueRow {
  id: string;
  name: string;
  location: string | null;
  capacity: number | null;
  isBookable: boolean;
  activityCount: number;
}

const EMPTY_FORM = { name: "", location: "", capacity: "", isBookable: true };

type Panel = { kind: "none" } | { kind: "new" } | { kind: "edit"; id: string };

const NOTICE_MS = 5000;
const FADE_MS = 400;

export function VenueManager({ venues }: { venues: VenueRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [panel, setPanel] = useState<Panel>({ kind: "none" });
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [noticeLeaving, setNoticeLeaving] = useState(false);
  const [query, setQuery] = useState("");

  // Confirmations fade out on their own; a refusal stays until dismissed.
  useEffect(() => {
    if (!notice?.ok) return;
    const fade = setTimeout(() => setNoticeLeaving(true), NOTICE_MS - FADE_MS);
    const clear = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => {
      clearTimeout(fade);
      clearTimeout(clear);
    };
  }, [notice]);

  function showNotice(ok: boolean, text: string) {
    setNoticeLeaving(false);
    setNotice({ ok, text });
  }

  /*
    The form is left as it is: the panel collapses over about 300ms, and
    clearing the fields now would make them blank out mid-animation. Opening
    always starts from a fresh or freshly filled form.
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

  // Put the cursor in the name field once the panel is opening, and let Escape
  // close whichever panel is open.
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

  function openEdit(v: VenueRow) {
    setErrors({});
    setNotice(null);
    setForm({
      name: v.name,
      location: v.location ?? "",
      capacity: v.capacity === null ? "" : String(v.capacity),
      isBookable: v.isBookable,
    });
    setPanel({ kind: "edit", id: v.id });
  }

  function handleSave(venueId?: string) {
    setErrors({});
    startTransition(async () => {
      const r = venueId
        ? await updateVenue({ venueId, ...form })
        : await createVenue(form);
      if (r.ok) {
        closePanel();
        showNotice(true, r.message ?? "Saved.");
        router.refresh();
        return;
      }
      if (r.errors) setErrors(r.errors);
      if (r.message) showNotice(false, r.message);
    });
  }

  function handleDelete(v: VenueRow) {
    if (!window.confirm(`Remove ${v.name}? This can't be undone.`)) return;
    setNotice(null);
    startTransition(async () => {
      const r = await deleteVenue({ venueId: v.id });
      showNotice(r.ok, r.message ?? (r.ok ? "Removed." : "That did not work."));
      if (r.ok) router.refresh();
    });
  }

  const q = query.trim().toLowerCase();
  const shown = q
    ? venues.filter((v) =>
        `${v.name} ${v.location ?? ""}`.toLowerCase().includes(q),
      )
    : venues;

  return (
    <div className="mx-auto w-full max-w-[1180px] space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="anim-up text-[32px] leading-tight sm:text-[36px]">
            Venues
          </h1>
          <p className="mt-2 max-w-prose text-sm text-muted-foreground">
            The halls and rooms activities can be booked in. Anything added
            here appears as a suggestion on the booking form, and a venue typed
            into a booking is added to this list too.
          </p>
        </div>

        <button
          type="button"
          onClick={toggleNew}
          aria-expanded={newOpen}
          aria-controls="new-venue-panel"
          className={`w-[8.75rem] gap-1.5 max-sm:w-full rounded-lg px-3.5 py-2 text-sm font-medium ${
            newOpen ? "btn-ghost" : "btn-primary"
          }`}
        >
          {/* The plus turns a quarter-turn into an ×, so the button reads as "close" while open. */}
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
          {newOpen ? "Close" : "Add venue"}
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
        Always mounted and animated by grid rows (0fr to 1fr), because content
        of unknown height can't be tweened with height itself. `inert` keeps
        the hidden fields out of the tab order and away from screen readers.
      */}
      <div
        id="new-venue-panel"
        inert={!newOpen}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[var(--ease-out)] ${
          newOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          <section
            aria-label="Add venue"
            className="surface relative overflow-hidden"
          >
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-1 bg-primary"
            />
            <div className="p-4 pl-5 sm:p-6 sm:pl-7">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"
                >
                  <PinIcon />
                </span>
                <div>
                  <h2 className="text-base font-semibold">Add a venue</h2>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    It shows up as a suggestion on the booking form right away.
                  </p>
                </div>
              </div>

              <div className="mt-5 space-y-5">
                <VenueFields
                  form={form}
                  setForm={setForm}
                  errors={errors}
                  nameRef={nameRef}
                  onSubmit={() => handleSave()}
                />
                <PanelActions
                  pending={pending}
                  onCancel={closePanel}
                  onSubmit={() => handleSave()}
                  label="Add venue"
                />
              </div>
            </div>
          </section>
        </div>
      </div>

      {venues.length > 0 && (
        <p className="text-[13px] text-muted-foreground">
          <span className="font-semibold text-foreground">{venues.length}</span>{" "}
          {venues.length === 1 ? "venue" : "venues"}
          {" · "}
          <span className="font-semibold text-foreground">
            {venues.filter((v) => v.activityCount > 0).length}
          </span>{" "}
          in use
        </p>
      )}

      {venues.length > 6 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
          placeholder="Search venues"
          aria-label="Search venues"
          maxLength={LIMITS.search}
          className="field-input w-full sm:w-72"
        />
      )}

      <div className="surface overflow-x-auto">
        {venues.length === 0 ? (
          <div className="anim-fade flex flex-col items-center gap-2 px-4 py-12 text-center">
            <span
              aria-hidden="true"
              className="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary"
            >
              <PinIcon />
            </span>
            <p className="text-sm font-semibold">No venues yet</p>
            <p className="max-w-xs text-[13px] text-muted-foreground">
              Add the first one with “Add venue”, or just type a venue when
              booking an activity.
            </p>
          </div>
        ) : shown.length === 0 ? (
          <p className="px-4 py-10 text-center text-sm text-muted-foreground">
            No venue matches “{query.trim()}”.
          </p>
        ) : (
          <table className="stack-rows w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-[var(--grid-line)] text-left">
                {["Venue", "Location", "Capacity", "Booking", "Used by", ""].map(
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
              {shown.map((v, i) => {
                const editing = panel.kind === "edit" && panel.id === v.id;
                return (
                  <Fragment key={v.id}>
                    <tr
                      className="anim-up transition-colors hover:bg-accent/40"
                      style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                    >
                      <td data-label="" className="px-3 py-2.5 font-medium [overflow-wrap:anywhere]">
                        {v.name}
                      </td>
                      <td data-label="Location" className="px-3 py-2.5 text-muted-foreground [overflow-wrap:anywhere]">
                        {v.location ?? "—"}
                      </td>
                      <td data-label="Capacity" className="px-3 py-2.5 text-muted-foreground">
                        {v.capacity ?? "—"}
                      </td>
                      <td data-label="Booking" className="px-3 py-2.5">
                        <span
                          title={
                            v.isBookable
                              ? "Two activities can't use it on the same dates"
                              : "No clash check, e.g. online meetings"
                          }
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                            v.isBookable
                              ? "border-primary/35 bg-primary/10 text-primary"
                              : "border-[var(--grid-line)] bg-accent/50 text-muted-foreground"
                          }`}
                        >
                          {v.isBookable ? "Clash-checked" : "No clash check"}
                        </span>
                      </td>
                      <td data-label="Used by" className="px-3 py-2.5 text-muted-foreground">
                        {v.activityCount === 0
                          ? "—"
                          : `${v.activityCount} ${v.activityCount === 1 ? "activity" : "activities"}`}
                      </td>
                      <td data-label="" className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5 sm:justify-end sm:whitespace-nowrap">
                          <RowButton onClick={() => openEdit(v)} disabled={pending}>
                            Edit
                          </RowButton>
                          <RowButton
                            onClick={() => handleDelete(v)}
                            disabled={pending || v.activityCount > 0}
                            destructive
                            title={
                              v.activityCount > 0
                                ? "Used by activities, so it can't be removed"
                                : undefined
                            }
                          >
                            Remove
                          </RowButton>
                        </div>
                      </td>
                    </tr>

                    {editing && (
                      <tr>
                        <td colSpan={6} className="bg-accent/30 px-3 py-4">
                          <div className="anim-open">
                          <h3 className="text-sm font-semibold [overflow-wrap:anywhere]">Edit {v.name}</h3>
                          <div className="mt-3 space-y-4">
                            <VenueFields
                              form={form}
                              setForm={setForm}
                              errors={errors}
                              onSubmit={() => handleSave(v.id)}
                            />
                            <PanelActions
                              pending={pending}
                              onCancel={closePanel}
                              onSubmit={() => handleSave(v.id)}
                              label="Save changes"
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
        )}
      </div>
    </div>
  );
}

function VenueFields({
  form,
  setForm,
  errors,
  nameRef,
  onSubmit,
}: {
  form: typeof EMPTY_FORM;
  setForm: React.Dispatch<React.SetStateAction<typeof EMPTY_FORM>>;
  errors: Record<string, string>;
  nameRef?: React.Ref<HTMLInputElement>;
  onSubmit: () => void;
}) {
  const invalid = (k: string) => (errors[k] ? true : undefined);
  /** Enter in any text field saves, like a normal form. */
  const submitOnEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onSubmit();
    }
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block sm:col-span-2">
        <span className="mb-1.5 block text-sm font-medium">
          Venue name<span className="ml-0.5 text-[var(--conflict)]">*</span>
        </span>
        <input
          ref={nameRef}
          type="text"
          value={form.name}
          maxLength={LIMITS.name}
          aria-invalid={invalid("name")}
          placeholder="e.g. Main Training Hall"
          onKeyDown={submitOnEnter}
          onChange={(e) => {
            // Read the event now: it is gone by the time the updater runs.
            const value = cleanFreeText(e.currentTarget.value);
            setForm((f) => ({ ...f, name: value }));
          }}
          className="field-input"
        />
        <FieldError message={errors.name} />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">
          Location <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <input
          type="text"
          value={form.location}
          maxLength={LIMITS.name}
          aria-invalid={invalid("location")}
          placeholder="e.g. 2nd floor, Regional Office"
          onKeyDown={submitOnEnter}
          onChange={(e) => {
            const value = cleanFreeText(e.currentTarget.value);
            setForm((f) => ({ ...f, location: value }));
          }}
          className="field-input"
        />
        <FieldError message={errors.location} />
      </label>

      <label className="block">
        <span className="mb-1.5 block text-sm font-medium">
          Capacity <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <input
          type="text"
          inputMode="numeric"
          value={form.capacity}
          maxLength={6}
          aria-invalid={invalid("capacity")}
          placeholder="Number of seats"
          onKeyDown={submitOnEnter}
          onChange={(e) => {
            const value = e.currentTarget.value.replace(/\D/g, "");
            setForm((f) => ({ ...f, capacity: value }));
          }}
          className="field-input"
        />
        <FieldError message={errors.capacity} />
      </label>

      <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-[var(--grid-line)] bg-accent/30 px-3.5 py-3 transition-colors hover:bg-accent/60 sm:col-span-2">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Check for clashes</span>
          <span className="block text-[12px] text-muted-foreground">
            Two activities can&apos;t use this venue on the same dates. Turn it
            off for places that hold many at once, like an online meeting.
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={form.isBookable}
          onChange={(e) => {
            const checked = e.currentTarget.checked;
            setForm((f) => ({ ...f, isBookable: checked }));
          }}
          className="peer sr-only"
        />
        <span
          aria-hidden="true"
          className="relative h-6 w-11 shrink-0 rounded-full bg-[var(--input)] transition-colors duration-200 peer-checked:bg-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary/40 peer-focus-visible:ring-offset-2 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform after:duration-300 after:ease-[var(--ease-spring)] after:content-[''] peer-checked:after:translate-x-5"
        />
      </label>
    </div>
  );
}

function PinIcon() {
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
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span className="mt-1 block text-[12px] text-[var(--conflict)]">{message}</span>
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
    <div className="flex items-center justify-end gap-2 border-t border-[var(--grid-line)] pt-4 max-sm:[&>button]:flex-1">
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
