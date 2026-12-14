"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { ConflictAlert } from "@/components/conflict-alert";
import {
  dropActivity,
  recordConducted,
  rescheduleActivity,
  restoreActivity,
} from "@/lib/actions";
import type { ConflictResult } from "@/lib/conflicts";
import { cleanFreeText, LIMITS } from "@/lib/validation";

type Mode = "rescheduled" | "dropped" | null;

interface Props {
  activityId: string;
  status: "PLANNED" | "CONDUCTED" | "RESCHEDULED" | "DROPPED";
  initial: {
    startDate: string;
    endDate: string;
  };
}

export function StatusActions({ activityId, status, initial }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<Mode>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<ConflictResult[]>([]);
  const [acknowledged, setAcknowledged] = useState<ConflictResult["kind"][]>([]);
  /** A message from the server that belongs to no single field. */
  const [formError, setFormError] = useState<string | null>(null);

  const [reason, setReason] = useState("");
  const [proposedStart, setProposedStart] = useState(initial.startDate);
  const [proposedEnd, setProposedEnd] = useState(initial.endDate);
  const [dropReason, setDropReason] = useState("");

  /** Conducted is final, and it is now a single tap, so ask once. */
  function confirmConducted() {
    if (window.confirm("Mark this activity as conducted? This cannot be undone.")) {
      handleConducted();
    }
  }

  function handleConducted() {
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      // No figures are collected: marking it conducted is the whole report.
      const r = await recordConducted({ activityId });
      if (r.ok) {
        router.refresh();
      } else if (r.errors) setErrors(r.errors);
      else if (r.message) setFormError(r.message);
    });
  }

  function handleReschedule() {
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const r = await rescheduleActivity({
        activityId,
        reasonForPostponement: reason,
        proposedStartDate: proposedStart,
        proposedEndDate: proposedEnd,
        acknowledgedConflicts: acknowledged,
      });
      if (r.ok) {
        setMode(null);
        router.refresh();
      } else if (r.conflicts?.length) {
        setConflicts(r.conflicts);
      } else if (r.errors) setErrors(r.errors);
      else if (r.message) setFormError(r.message);
    });
  }

  function handleDrop() {
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      const r = await dropActivity({ activityId, reasonForDropping: dropReason });
      if (r.ok) {
        setMode(null);
        router.refresh();
      } else if (r.errors) setErrors(r.errors);
      else if (r.message) setFormError(r.message);
    });
  }

  if (status === "DROPPED") {
    return (
      <div className="surface anim-up px-5 py-[18px]">
        <h2 className="text-[19px]">Dropped</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          This activity is archived. It stays on record but no longer appears on
          the active calendar.
        </p>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              await restoreActivity(activityId);
              router.refresh();
            })
          }
          className="btn-ghost mt-3 w-full sm:w-auto"
        >
          {pending ? "Restoring…" : "Restore to calendar"}
        </button>
      </div>
    );
  }

  // Conducted is final: it cannot be rescheduled or dropped, and there is no
  // report to fill in, so there is nothing left to offer.
  if (status === "CONDUCTED") return null;

  return (
    <div className="surface overflow-hidden">
      <h2 className="eyebrow border-b border-[var(--grid-line)] px-5 py-3 font-sans">
        Update status
      </h2>

      <div key={mode ?? "choose"} className="anim-swap px-5 py-4">
        {formError && (
          <p role="alert" className="anim-alert mb-3 rounded-[10px] border border-[var(--conflict-border)] bg-[var(--conflict-bg)] px-3.5 py-2.5 text-sm text-[var(--conflict-text)]">
            {formError}
          </p>
        )}

        {mode === null && (
          <>
            <p className="text-[13px] text-muted-foreground">
              Mark it conducted, move it to a new date, or drop it.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button type="button" onClick={confirmConducted} disabled={pending} className="press lift col-span-2 min-h-11 rounded-[10px] sm:col-span-1 border border-[var(--status-conducted-border)] bg-[var(--status-conducted-bg)] px-4 text-[15px] font-semibold text-[var(--status-conducted)]">
                {pending ? "Saving…" : "Mark Conducted"}
              </button>
              <button type="button" onClick={() => setMode("rescheduled")} className="press lift min-h-11 rounded-[10px] border border-dashed border-[var(--status-rescheduled-border)] bg-[var(--status-rescheduled-bg)] px-4 text-[15px] font-semibold text-[var(--status-rescheduled)]">
                Reschedule
              </button>
              <button type="button" onClick={() => setMode("dropped")} className="press lift min-h-11 rounded-[10px] border border-[var(--status-dropped-border)] bg-[var(--status-dropped-bg)] px-4 text-[15px] font-semibold text-[var(--status-dropped)]">
                Drop
              </button>
            </div>
          </>
        )}

        {mode === "rescheduled" && (
          <div className="space-y-4">
            <p className="text-[13px] text-muted-foreground">
              The new schedule is re-checked against the calendar, and this
              postponement joins the catch-up plan.
            </p>

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">
                Reason for postponement<span className="ml-0.5 text-[var(--conflict)]">*</span>
              </span>
              <textarea value={reason} maxLength={LIMITS.reason} onChange={(e) => setReason(cleanFreeText(e.currentTarget.value))} rows={3} className="field-input" aria-invalid={errors.reasonForPostponement ? true : undefined} />
              {errors.reasonForPostponement && <span className="mt-1 block text-[12px] text-[var(--conflict)]">{errors.reasonForPostponement}</span>}
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">New start date</span>
                <input type="date" value={proposedStart} onChange={(e) => setProposedStart(e.currentTarget.value)} className="field-input" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium">New end date</span>
                <input type="date" value={proposedEnd} min={proposedStart} onChange={(e) => setProposedEnd(e.currentTarget.value)} className="field-input" aria-invalid={errors.proposedEndDate ? true : undefined} />
                {errors.proposedEndDate && <span className="mt-1 block text-[12px] text-[var(--conflict)]">{errors.proposedEndDate}</span>}
              </label>
            </div>

            {conflicts.map((c) => (
              <ConflictAlert
                key={c.kind}
                conflict={c}
                acknowledged={acknowledged.includes(c.kind)}
                onAcknowledge={(kind, v) =>
                  setAcknowledged((prev) => (v ? [...new Set([...prev, kind])] : prev.filter((k) => k !== kind)))
                }
              />
            ))}

            <Actions pending={pending} onCancel={() => setMode(null)} onSubmit={handleReschedule} label="Reschedule" />
          </div>
        )}

        {mode === "dropped" && (
          <div className="space-y-4">
            <p className="text-[13px] text-muted-foreground">
              The activity leaves the active calendar but stays in the archive.
              It can be restored.
            </p>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">
                Reason for dropping<span className="ml-0.5 text-[var(--conflict)]">*</span>
              </span>
              <textarea value={dropReason} maxLength={LIMITS.reason} onChange={(e) => setDropReason(cleanFreeText(e.currentTarget.value))} rows={3} className="field-input" aria-invalid={errors.reasonForDropping ? true : undefined} />
              {errors.reasonForDropping && <span className="mt-1 block text-[12px] text-[var(--conflict)]">{errors.reasonForDropping}</span>}
            </label>
            <Actions pending={pending} onCancel={() => setMode(null)} onSubmit={handleDrop} label="Drop activity" destructive />
          </div>
        )}
      </div>
    </div>
  );
}

function Actions({ pending, onCancel, onSubmit, label, destructive }: { pending: boolean; onCancel: () => void; onSubmit: () => void; label: string; destructive?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={onCancel} className="btn-ghost">
        Cancel
      </button>
      <button type="button" onClick={onSubmit} disabled={pending} className={`btn-primary ml-auto ${destructive ? "bg-[var(--conflict)]" : ""}`}>
        {pending ? "Saving…" : label}
      </button>
    </div>
  );
}
