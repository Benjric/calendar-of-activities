"use client";

import { useMemo } from "react";

import { useCombobox } from "@/components/use-combobox";
import { cleanFreeText, LIMITS } from "@/lib/validation";

export interface DivisionOption {
  id: string;
  name: string;
  acronym: string | null;
}

function label(d: DivisionOption): string {
  return d.acronym ? `${d.acronym} — ${d.name}` : d.name;
}

/**
 * Typed lead division with memory.
 *
 * The known divisions are suggested as you type, matched on the name or the
 * acronym. A name that matches nothing is valid — it is created on save and
 * suggested from then on, the same as venues and programs.
 */
export function DivisionCombobox({
  value,
  onChange,
  divisions,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  divisions: DivisionOption[];
  className?: string;
}) {
  const query = value.trim().toLowerCase();

  const matches = useMemo(() => {
    if (!query) return divisions.slice(0, 8);
    return divisions
      .filter(
        (d) =>
          d.name.toLowerCase().includes(query) ||
          (d.acronym?.toLowerCase().includes(query) ?? false),
      )
      .slice(0, 8);
  }, [divisions, query]);

  /** Typing the exact name or acronym means a known division, not a new one. */
  const exact = useMemo(
    () =>
      divisions.find(
        (d) => d.name.toLowerCase() === query || d.acronym?.toLowerCase() === query,
      ),
    [divisions, query],
  );

  const isNew = query.length > 0 && !exact;

  const { listId, open, setOpen, highlight, setHighlight, wrapRef, select, inputProps } =
    useCombobox<DivisionOption>({
      matches,
      onSelect: (d) => onChange(d.name),
    });

  return (
    <div ref={wrapRef} className="relative">
      <input
        {...inputProps}
        value={value}
        maxLength={LIMITS.name}
        placeholder="Type a division, e.g. HRD"
        onChange={(e) => {
          onChange(cleanFreeText(e.currentTarget.value));
          setOpen(true);
          setHighlight(-1);
        }}
        className={className}
      />

      {open && matches.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="surface-raised absolute z-20 mt-1 max-h-60 w-full overflow-y-auto p-1"
        >
          {matches.map((d, i) => (
            <li key={d.id} role="option" aria-selected={i === highlight}>
              <button
                type="button"
                onMouseEnter={() => setHighlight(i)}
                onClick={() => select(d)}
                className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                  i === highlight ? "bg-accent" : ""
                }`}
              >
                <span className="min-w-0 flex-1 truncate font-medium">{label(d)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {isNew && (
        <p className="mt-1.5 flex items-start gap-1.5 text-[12px] text-muted-foreground">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" aria-hidden="true" className="mt-0.5 size-3.5 shrink-0"><path d="M12 5v14M5 12h14" /></svg>
          <span>
            <span className="font-medium text-foreground">
              &ldquo;{value.trim()}&rdquo;
            </span>{" "}
            is new. It will be saved on booking and suggested next time.
          </span>
        </p>
      )}
    </div>
  );
}
