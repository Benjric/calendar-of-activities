"use client";

import type { InputHTMLAttributes } from "react";

/**
 * A number box that cannot be typed past its limit.
 *
 * `<input type="number">` takes any number of digits and only complains on
 * submit, so a held-down 0 fills the box. This one checks every keystroke:
 * an edit that would exceed `max`, add a third decimal (or any, when
 * `decimals` is 0), or add a stray character is simply not applied. Leading
 * zeros collapse, and pasted commas or spaces are dropped. The server still
 * validates everything; this only keeps the field honest while typing.
 */
export function AmountInput({
  value,
  onValueChange,
  max,
  decimals = 2,
  ...rest
}: {
  value: string;
  onValueChange: (v: string) => void;
  max: number;
  decimals?: number;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type" | "max">) {
  return (
    <input
      {...rest}
      type="text"
      inputMode={decimals > 0 ? "decimal" : "numeric"}
      autoComplete="off"
      value={value}
      onChange={(e) => {
        const next = acceptAmount(e.currentTarget.value, max, decimals);
        if (next !== null) onValueChange(next);
      }}
    />
  );
}

/**
 * The keystroke rule: the cleaned value if the edit is allowed, or null to
 * leave the box as it was.
 */
export function acceptAmount(raw: string, max: number, decimals: number): string | null {
  const next = raw
    .replace(/[,\s]/g, "")
    // "0005" -> "5", but keep "0" and "0.5".
    .replace(/^0+(?=\d)/, "");
  const shape = decimals > 0 ? /^\d*(\.\d*)?$/ : /^\d*$/;
  if (!shape.test(next)) return null;
  const fraction = next.split(".")[1];
  if (fraction !== undefined && fraction.length > decimals) return null;
  if (next !== "" && next !== "." && Number(next) > max) return null;
  return next;
}
