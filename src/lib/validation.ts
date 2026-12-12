import { z } from "zod";

/**
 * One schema validating both the client form and the server action.
 *
 * Server Functions are reachable by direct POST, not only through the UI, so the
 * server re-validates everything regardless of what the client checked.
 */

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");

/**
 * Length limits for every free-text field. The schemas below enforce them on
 * the server (Server Functions are reachable by direct POST), and the forms
 * set the same numbers as `maxLength`, so nothing can be flooded either way.
 */
export const LIMITS = {
  title: 150,
  /** Programs, venues, focal persons, "other" fund source. */
  name: 100,
  /** An account holder's name. */
  personName: 80,
  email: 254,
  /** bcrypt only reads the first 72 bytes, so more would be silently ignored. */
  password: 72,
  /** Reasons for postponing or dropping. */
  reason: 1000,
  /** Notable practice and justification. */
  narrative: 1000,
  search: 100,
  id: 64,
} as const;

const tooLong = (max: number) => `Keep it to ${max.toLocaleString("en-US")} characters or fewer`;

/**
 * Anti-spam for free text. Holding a key down or pasting a wall of one
 * character is never real input, so:
 *   - no character other than a digit may repeat more than 3 times in a row
 *     ("Hmmm" is fine, "aaaaaaa" and "!!!!!!" are not), and
 *   - no unbroken run of digits may exceed `maxDigits` (commas break a run,
 *     so "1,000,000" is three short runs).
 * Forms apply `cleanFreeText` as the user types; the server refuses anything
 * the cleaner would have changed.
 */
export const DIGIT_RUN = { indicator: 7, text: 11 } as const;

export function cleanFreeText(raw: string, maxDigits: number = DIGIT_RUN.text): string {
  return raw
    .replace(/(\D)\1{3,}/gu, "$1$1$1")
    .replace(new RegExp(`\\d{${maxDigits + 1},}`, "g"), (run) => run.slice(0, maxDigits));
}

export function spamTextError(value: string, maxDigits: number = DIGIT_RUN.text): string | undefined {
  if (/(\D)\1{3,}/u.test(value)) return "Remove the repeated characters";
  if (new RegExp(`\\d{${maxDigits + 1},}`).test(value)) {
    return `Numbers can be at most ${maxDigits} digits long`;
  }
  return undefined;
}

/** Optional text with a length cap. Blank ("" from a form) means absent. */
const optionalTextMax = (max: number) =>
  z
    .string()
    .trim()
    .max(max, tooLong(max))
    .transform((v) => (v === "" ? undefined : v))
    .optional();

/** Optional free text with a length cap and the anti-spam rule. */
const freeTextMax = (max: number, maxDigits: number = DIGIT_RUN.text) =>
  optionalTextMax(max).superRefine((v, ctx) => {
    const message = spamTextError(v ?? "", maxDigits);
    if (message) ctx.addIssue({ code: "custom", message });
  });

/** Required free text: trimmed, at least `min`, at most `max`, no spam. */
const requiredText = (min: number, minMessage: string, max: number) =>
  z
    .string()
    .trim()
    .min(min, minMessage)
    .max(max, tooLong(max))
    .superRefine((v, ctx) => {
      const message = spamTextError(v);
      if (message) ctx.addIssue({ code: "custom", message });
    });

const idString = z.string().min(1).max(LIMITS.id);

/**
 * Targets and accomplishments are stored as DECIMAL(14,2): at most 12 digits
 * before the point and 2 after. Anything larger used to pass this check and
 * then crash the whole page when Postgres refused it, so the limit is enforced
 * here, where it becomes a message beside the field. Commas and spaces are
 * accepted ("250,000") and stripped.
 */
const DECIMAL_MAX = 1_000_000_000_000; // exclusive: 999,999,999,999.99 fits

const optionalDecimal = z
  .string()
  .trim()
  .transform((v) => v.replace(/[,\s]/g, ""))
  .transform((v) => (v === "" ? undefined : v))
  .optional()
  .refine((v) => v === undefined || !v.startsWith("-"), "Cannot be negative")
  .refine((v) => v === undefined || /^\d+(\.\d+)?$/.test(v), "Enter a plain number, like 250000")
  .refine((v) => v === undefined || /^\d+(\.\d{1,2})?$/.test(v), "Use at most 2 decimal places")
  .refine((v) => v === undefined || Number(v) < DECIMAL_MAX, "Must be less than 1,000,000,000,000");

/** Office limits, below what the columns could hold. */
export const MAX_PARTICIPANTS = 1_000;
export const MAX_FINANCIAL_TARGET = 2_000_000;
/** The most any other amount box accepts: what DECIMAL(14,2) can hold. */
export const MAX_AMOUNT = 999_999_999_999.99;

/** For labels and messages: "2,000,000". */
export const MAX_FINANCIAL_TARGET_LABEL = MAX_FINANCIAL_TARGET.toLocaleString("en-US");

/** A financial target: a valid amount, and no more than the office cap. */
const financialTargetField = optionalDecimal.refine(
  (v) => v === undefined || Number(v) <= MAX_FINANCIAL_TARGET,
  `The financial target can be at most ₱${MAX_FINANCIAL_TARGET_LABEL}`,
);

/**
 * Accomplishments take the same office limits as targets. They may exceed
 * their own target (that is a Gain), but not the limit itself: more people
 * than any activity may hold, or more money than any target may set, is a
 * typo, not an achievement.
 */
const physicalAccomplishmentField = optionalDecimal
  .refine((v) => v === undefined || /^\d+$/.test(v), "Enter a whole number of people")
  .refine(
    (v) => v === undefined || Number(v) <= MAX_PARTICIPANTS,
    "No more than 1,000 people",
  );

const financialAccomplishmentField = optionalDecimal.refine(
  (v) => v === undefined || Number(v) <= MAX_FINANCIAL_TARGET,
  `The financial accomplishment can be at most ₱${MAX_FINANCIAL_TARGET_LABEL}`,
);

function firstError(schema: z.ZodType, value: string): string | undefined {
  const r = schema.safeParse(value);
  return r.success ? undefined : r.error.issues[0]?.message;
}

/** The same rules, for a form to check a field before submitting. */
export const decimalError = (value: string) => firstError(optionalDecimal, value);
export const financialTargetError = (value: string) => firstError(financialTargetField, value);

/**
 * A performance indicator names what is measured ("No. of school heads
 * trained"), so it must contain words, not only digits, and stay short enough
 * to read on a card.
 */
export const MAX_INDICATOR_LENGTH = 150;

export function performanceIndicatorError(value: string): string | undefined {
  const v = value.trim();
  if (v === "") return undefined;
  if (v.length > MAX_INDICATOR_LENGTH) return "Keep it to 150 characters or fewer";
  if (!/\p{L}/u.test(v)) return "Describe what is measured, e.g. No. of school heads trained";
  return undefined;
}

/**
 * A person's name: letters in any language (ñ, é…), spaces, and the
 * punctuation real names use — "Ma. Teresa", "Dela Cruz-Santos", "O'Neil",
 * "Reyes, Jr." No digits or other symbols.
 */
const NAME_ALLOWED = /^[\p{L}\p{M}\s.'’,-]+$/u;

/** Strips characters a name cannot contain, for use as someone types. */
export function cleanPersonNameInput(raw: string): string {
  return raw.replace(/[^\p{L}\p{M}\s.'’,-]/gu, "");
}

export function personNameError(value: string): string | undefined {
  const v = value.trim();
  if (v === "") return undefined;
  if (!NAME_ALLOWED.test(v)) return "Use letters only, no numbers or symbols";
  if ((v.match(/\p{L}/gu) ?? []).length < 2) return "Enter the person's full name";
  return undefined;
}

/**
 * The physical target counts people, so it is a whole number and cannot
 * exceed the participants expected. With no head count recorded, the overall
 * participant limit applies instead.
 */
export function physicalTargetError(
  value: string,
  participantCount: number | null | undefined,
): string | undefined {
  const base = decimalError(value);
  if (base) return base;
  const v = value.replace(/[,\s]/g, "");
  if (v === "") return undefined;
  if (!/^\d+$/.test(v)) return "Enter a whole number of people";
  if (participantCount != null) {
    if (Number(v) > participantCount) {
      return `Can't be more than the ${participantCount.toLocaleString("en-US")} ${
        participantCount === 1 ? "participant" : "participants"
      } expected`;
    }
  } else if (Number(v) > MAX_PARTICIPANTS) {
    return "No more than 1,000 people";
  }
  return undefined;
}

export const bookingSchema = z
  .object({
    title: requiredText(3, "Give the activity a title", LIMITS.title),

    /**
     * Programs, like venues, are typed rather than selected. An unrecognised
     * name is created on save and becomes a suggestion for the next booking.
     */
    programName: freeTextMax(LIMITS.name),

    startDate: dateString,
    endDate: dateString,

    /**
     * Venues are typed, not selected. An unrecognised name is created on save
     * and becomes a suggestion for the next booking.
     */
    venueName: freeTextMax(LIMITS.name),
    /**
     * The lead division is typed too: a known name or acronym is reused, an
     * unrecognised one is created on save and suggested next time.
     */
    leadDivisionName: freeTextMax(LIMITS.name),
    /**
     * Focal persons are typed too. An unrecognised name is created on save
     * and becomes a suggestion for the next booking.
     */
    focalPersonName: optionalTextMax(LIMITS.name).superRefine((v, ctx) => {
      const message = personNameError(v ?? "");
      if (message) ctx.addIssue({ code: "custom", message });
    }),
    participantIds: z.array(idString).max(MAX_PARTICIPANTS).default([]),

    /** How many participants are expected. Blank means not yet known. */
    participantCount: z
      .string()
      .trim()
      .transform((v) => (v === "" ? undefined : v))
      .optional()
      .refine((v) => v === undefined || /^\d+$/.test(v), "Enter a whole number")
      .transform((v) => (v === undefined ? undefined : Number(v)))
      .refine((v) => v === undefined || v <= MAX_PARTICIPANTS, "No more than 1,000 participants"),

    type: z.enum(["LND", "NON_LND"]),
    performanceIndicator: freeTextMax(MAX_INDICATOR_LENGTH, DIGIT_RUN.indicator).superRefine((v, ctx) => {
      const message = performanceIndicatorError(v ?? "");
      if (message) ctx.addIssue({ code: "custom", message });
    }),
    hasFinancialReq: z.boolean().default(false),
    sourceOfFund: z.enum(["MOOE", "HRTD", "PSF", "OTHER"]).optional(),
    sourceOfFundOther: freeTextMax(LIMITS.name),

    physicalTarget: optionalDecimal,
    financialTarget: financialTargetField,

    /** Conflict kinds the user explicitly chose to proceed past. */
    acknowledgedConflicts: z.array(z.enum(["DATE", "VENUE", "PARTICIPANT"])).default([]),
  })
  .refine((v) => v.endDate >= v.startDate, {
    message: "The end date cannot fall before the start date",
    path: ["endDate"],
  })
  .refine((v) => !v.hasFinancialReq || Boolean(v.sourceOfFund), {
    message: "Select a source of fund",
    path: ["sourceOfFund"],
  })
  .refine(
    (v) => v.sourceOfFund !== "OTHER" || Boolean(v.sourceOfFundOther),
    { message: "Name the other fund source", path: ["sourceOfFundOther"] },
  )
  .superRefine((v, ctx) => {
    const message = physicalTargetError(v.physicalTarget ?? "", v.participantCount);
    if (message) ctx.addIssue({ code: "custom", path: ["physicalTarget"], message });
  });

export type BookingInput = z.infer<typeof bookingSchema>;

/**
 * Conducted reporting.
 *
 * The narrative requirement is deliberately NOT encoded as "always required":
 * it depends on the sign of each variance, which only the server can compute
 * from the submitted numbers. `validateConductedNarratives` below does that.
 */
export const conductedSchema = z.object({
  activityId: idString,
  physicalTarget: optionalDecimal,
  physicalAccomplishment: physicalAccomplishmentField,
  financialTarget: financialTargetField,
  financialAccomplishment: financialAccomplishmentField,
  physicalNotablePractice: freeTextMax(LIMITS.narrative),
  physicalJustification: freeTextMax(LIMITS.narrative),
  financialNotablePractice: freeTextMax(LIMITS.narrative),
  financialJustification: freeTextMax(LIMITS.narrative),
});

export const rescheduleSchema = z
  .object({
    activityId: idString,
    reasonForPostponement: requiredText(5, "State the reason for postponement", LIMITS.reason),
    proposedStartDate: dateString,
    proposedEndDate: dateString,
    acknowledgedConflicts: z.array(z.enum(["DATE", "VENUE", "PARTICIPANT"])).default([]),
  })
  .refine((v) => v.proposedEndDate >= v.proposedStartDate, {
    message: "The end date cannot fall before the start date",
    path: ["proposedEndDate"],
  });

export const dropSchema = z.object({
  activityId: idString,
  reasonForDropping: requiredText(5, "State the reason for dropping", LIMITS.reason),
});

/**
 * Accounts.
 *
 * Email is lower-cased here because `authorize` in `src/auth.ts` looks the
 * account up by the lower-cased address. Storing "A@x.gov.ph" would create an
 * account nobody could ever sign in to.
 */
const accountEmail = z
  .string()
  .trim()
  .toLowerCase()
  .max(LIMITS.email, "That email address is too long")
  .email("Enter a valid email address");

const accountPassword = z
  .string()
  .min(8, "Use at least 8 characters")
  .max(LIMITS.password, "Use at most 72 characters");

export const roleEnum = z.enum(["ADMIN", "PROGRAM_MANAGER", "VIEWER"]);

export const createAccountSchema = z.object({
  name: z.string().trim().min(2, "Enter the person's name").max(LIMITS.personName, tooLong(LIMITS.personName)),
  email: accountEmail,
  password: accountPassword,
  role: roleEnum,
  divisionId: optionalTextMax(LIMITS.id),
  personId: optionalTextMax(LIMITS.id),
});

/** Password is absent here — resetting it is its own deliberate action. */
export const updateAccountSchema = z.object({
  userId: idString,
  name: z.string().trim().min(2, "Enter the person's name").max(LIMITS.personName, tooLong(LIMITS.personName)),
  email: accountEmail,
  role: roleEnum,
  divisionId: optionalTextMax(LIMITS.id),
  personId: optionalTextMax(LIMITS.id),
});

export const resetPasswordSchema = z.object({
  userId: idString,
  password: accountPassword,
});

export const setAccountActiveSchema = z.object({
  userId: idString,
  isActive: z.boolean(),
});

/**
 * Self-registration. No role field: whoever registers gets the default
 * (Viewer), and only an Administrator can raise it.
 */
export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name").max(LIMITS.personName, tooLong(LIMITS.personName)),
    email: accountEmail,
    password: accountPassword,
    confirmPassword: z.string().max(LIMITS.password),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export const verifyCodeSchema = z.object({
  email: accountEmail,
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code"),
});

export const resendCodeSchema = z.object({
  email: accountEmail,
});
