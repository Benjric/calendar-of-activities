"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { markNotificationsSeen } from "@/lib/notification-actions";

export interface BellItem {
  id: string;
  title: string;
  dates: string;
  when: string;
  by: string | null;
  unread: boolean;
}

export interface ReminderItem {
  id: string;
  title: string;
  dates: string;
  when: string;
}

/**
 * The header bell: activities you booked that have ended but still say
 * Planned (a task, shown first), then activities other people booked recently. Opening the panel
 * marks them read; the dots stay on what was new until the panel closes, so
 * the reader can still see which ones they had not seen.
 *
 * The header keys this component by its data, so fresh counts from the server
 * remount it rather than being copied into state.
 */
export function NotificationBell({
  items,
  unread,
  reminders,
  reminderTotal,
}: {
  items: BellItem[];
  unread: number;
  reminders: ReminderItem[];
  reminderTotal: number;
}) {
  const [open, setOpen] = useState(false);
  const [unseen, setUnseen] = useState(unread);
  /* Reminders are tasks, not news: opening the panel never clears them. */
  const count = unseen + reminderTotal;
  const [newIds, setNewIds] = useState(() => new Set(items.filter((i) => i.unread).map((i) => i.id)));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  });

  function close() {
    if (!open) return;
    setOpen(false);
    setNewIds(new Set());
  }

  function toggle() {
    if (open) return close();
    setOpen(true);
    if (unseen > 0) {
      setUnseen(0);
      void markNotificationsSeen();
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          reminderTotal > 0
            ? `Notifications, ${reminderTotal} ${reminderTotal === 1 ? "activity needs" : "activities need"} a status update${unseen > 0 ? `, ${unseen} new` : ""}`
            : count > 0
              ? `Notifications, ${count} new`
              : "Notifications"
        }
        className={`press relative grid size-12 place-items-center rounded-full border transition-colors ${
          reminderTotal > 0
            ? "bell-attn border-[var(--conflict)] bg-[var(--conflict-bg)] text-[var(--conflict-text)] hover:bg-[var(--conflict-wash)]"
            : "border-border bg-card text-[var(--body-muted)] hover:bg-accent hover:text-foreground"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`size-6 ${reminderTotal > 0 ? "bell-attn-icon" : count > 0 ? "bell-ring" : ""}`}
        >
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {count > 0 && (
          <span
            key={count}
            aria-hidden="true"
            className="anim-spring absolute -top-1.5 -right-1.5 grid h-6 min-w-6 place-items-center rounded-full border-2 border-card bg-[var(--conflict)] px-1.5 text-xs font-bold text-white tabular-nums shadow-sm"
          >
            {count > 9 ? "9+" : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications"
          // Phones: the avatar sits right of the bell, so a panel hung from
          // the bell's edge would run off the left of the screen. Pin it to
          // both screen edges under the header row instead. (The sticky
          // header's backdrop blur makes it the containing block for `fixed`;
          // it spans the screen and sits at the top, so the result is the same.)
          className="surface-raised anim-open z-40 origin-top-right overflow-hidden max-sm:fixed max-sm:inset-x-3 max-sm:top-[68px] max-sm:max-h-[calc(100dvh-84px)] max-sm:overflow-y-auto sm:absolute sm:right-0 sm:mt-2 sm:w-[380px]"
        >
          {reminders.length > 0 && (
            <>
              <div className="flex items-center justify-between border-b border-[var(--grid-line)] px-4 py-3">
                <span className="eyebrow">Needs a status update</span>
                <span className="text-xs text-muted-foreground">
                  {reminderTotal} of yours
                </span>
              </div>
              <ul className="max-h-[260px] divide-y divide-[var(--grid-line)] overflow-y-auto border-b border-[var(--grid-line)]">
                {reminders.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`/activities/${r.id}#status-actions`}
                      onClick={close}
                      className="flex gap-3 px-4 py-3 transition-colors hover:bg-[var(--header-bg)]"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-[var(--status-rescheduled-bg)] text-[var(--status-rescheduled)]"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" />
                        </svg>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-snug">
                          <strong className="text-primary">{r.title}</strong> is still
                          Planned — update its status
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                          {r.dates} · {r.when}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="flex items-center justify-between border-b border-[var(--grid-line)] px-4 py-3">
            <span className="eyebrow">Newly booked</span>
            <span className="text-xs text-muted-foreground">Last 30 days</span>
          </div>

          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 px-6 py-8 text-center">
              <svg viewBox="0 0 24 24" fill="none" stroke="var(--meter-target)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-7">
                <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              <strong className="text-sm">Nothing new</strong>
              <span className="text-[13px] text-muted-foreground">
                Activities other people book will appear here.
              </span>
            </div>
          ) : (
            <ul className="max-h-[420px] divide-y divide-[var(--grid-line)] overflow-y-auto">
              {items.map((n, i) => {
                const isNew = newIds.has(n.id);
                return (
                  <li
                    key={n.id}
                    className="anim-up"
                    style={{ animationDelay: `${Math.min(i * 0.03, 0.3).toFixed(2)}s` }}
                  >
                    <Link
                      href={`/activities/${n.id}`}
                      onClick={close}
                      className={`flex gap-3 px-4 py-3 transition-colors hover:bg-[var(--header-bg)] ${isNew ? "bg-[var(--primary-tint)]" : ""}`}
                    >
                      <span
                        aria-hidden="true"
                        className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-[var(--status-planned-bg)] text-[var(--status-planned)]"
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                          <rect x="3" y="5" width="18" height="16" rx="2" />
                          <path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5" />
                        </svg>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-snug">
                          <strong>{n.by ?? "Someone"}</strong> booked{" "}
                          <strong className="text-primary">{n.title}</strong>
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">
                          {n.dates} · {n.when}
                        </span>
                      </span>
                      {isNew && (
                        <span aria-label="New" className="mt-2 size-2 shrink-0 rounded-full bg-primary" />
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
