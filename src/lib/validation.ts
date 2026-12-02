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

/** Blank optional fields arrive as "" from FormData; treat them as absent. */
const optionalText = z
  .string()
  .trim()
  .transform((v) => (v === "" ? undefined : v))
  .optional();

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
    title: z.string().trim().min(3, "Give the activity a title"),

    /**
     * Programs, like venues, are typed rather than selected. An unrecognised
     * name is created on save and becomes a suggestion for the next booking.
     */
    programName: optionalText,

    startDate: dateString,
    endDate: dateString,

    /**
     * Venues are typed, not selected. An unrecognised name is created on save
     * and becomes a suggestion for the next booking.
     */
    venueName: optionalText,
    leadDivisionId: optionalText,
    /**
     * Focal persons are typed too. An unrecognised name is created on save
     * and becomes a suggestion for the next booking.
     */
    focalPersonName: optionalText,
    participantIds: z.array(z.string()).default([]),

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
    performanceIndicator: optionalText.superRefine((v, ctx) => {
      const message = performanceIndicatorError(v ?? "");
      if (message) ctx.addIssue({ code: "custom", message });
    }),
    hasFinancialReq: z.boolean().default(false),
    sourceOfFund: z.enum(["MOOE", "HRTD", "PSF", "OTHER"]).optional(),
    sourceOfFundOther: optionalText,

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
  activityId: z.string().min(1),
  physicalTarget: optionalDecimal,
  physicalAccomplishment: optionalDecimal,
  financialTarget: financialTargetField,
  financialAccomplishment: optionalDecimal,
  physicalNotablePractice: optionalText,
  physicalJustification: optionalText,
  financialNotablePractice: optionalText,
  financialJustification: optionalText,
});

export const rescheduleSchema = z
  .object({
    activityId: z.string().min(1),
    reasonForPostponement: z.string().trim().min(5, "State the reason for postponement"),
    proposedStartDate: dateString,
    proposedEndDate: dateString,
    acknowledgedConflicts: z.array(z.enum(["DATE", "VENUE", "PARTICIPANT"])).default([]),
  })
  .refine((v) => v.proposedEndDate >= v.proposedStartDate, {
    message: "The end date cannot fall before the start date",
    path: ["proposedEndDate"],
  });

export const dropSchema = z.object({
  activityId: z.string().min(1),
  reasonForDropping: z.string().trim().min(5, "State the reason for dropping"),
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
  .email("Enter a valid email address");

const accountPassword = z
  .string()
  .min(8, "Use at least 8 characters");

export const roleEnum = z.enum(["ADMIN", "PROGRAM_MANAGER", "VIEWER"]);

export const createAccountSchema = z.object({
  name: z.string().trim().min(2, "Enter the person's name"),
  email: accountEmail,
  password: accountPassword,
  role: roleEnum,
  divisionId: optionalText,
  personId: optionalText,
});

/** Password is absent here — resetting it is its own deliberate action. */
export const updateAccountSchema = z.object({
  userId: z.string().min(1),
  name: z.string().trim().min(2, "Enter the person's name"),
  email: accountEmail,
  role: roleEnum,
  divisionId: optionalText,
  personId: optionalText,
});

export const resetPasswordSchema = z.object({
  userId: z.string().min(1),
  password: accountPassword,
});

export const setAccountActiveSchema = z.object({
  userId: z.string().min(1),
  isActive: z.boolean(),
});

/**
 * Self-registration. No role field: whoever registers gets the default
 * (Viewer), and only an Administrator can raise it.
 */
export const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name"),
    email: accountEmail,
    password: accountPassword,
    confirmPassword: z.string(),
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
