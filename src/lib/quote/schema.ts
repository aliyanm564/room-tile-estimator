// Zod schemas for the public, customer-facing API (validated at the boundary; never trust the browser).
import * as z from "zod/v4";

export const PRODUCT_TYPES = ["hardwood", "engineered", "laminate", "lvp", "tile", "carpet", "other"] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const PRODUCT_TYPE_LABELS: Record<ProductType, string> = {
  hardwood: "Solid hardwood",
  engineered: "Engineered hardwood",
  laminate: "Laminate",
  lvp: "Luxury vinyl plank",
  tile: "Tile",
  carpet: "Carpet",
  other: "Other",
};

/** Slug as used in customer links. Matches the companies_slug_format DB constraint. */
export const SlugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/);

const money = z.number().positive().max(10_000).refine(Number.isFinite);

/** A products row as read from the database (PostgREST returns numeric columns as JSON numbers). */
export const ProductRowSchema = z.object({
  id: z.uuid(),
  company_id: z.uuid(),
  name: z.string().min(1).max(120),
  type: z.enum(PRODUCT_TYPES),
  size_label: z.string().max(60).nullable(),
  sqft_per_box: z.number().positive().nullable(),
  material_price_per_sqft: money,
  install_price_per_sqft: money.nullable(),
  image_path: z.string().max(300).nullable(),
  active: z.boolean(),
  sort_order: z.number().int(),
});
export type ProductRow = z.infer<typeof ProductRowSchema>;

export const CompanyRowSchema = z.object({
  id: z.uuid(),
  slug: SlugSchema,
  name: z.string().min(1).max(120),
  logo_path: z.string().max(300).nullable(),
  contact_email: z.string().nullable(),
  contact_phone: z.string().nullable(),
  waste_pct: z.number().min(0).max(0.5),
  daily_analysis_limit: z.number().int().min(0),
  active: z.boolean(),
});
export type CompanyRow = z.infer<typeof CompanyRowSchema>;

// ---- Quote submission ------------------------------------------------------------------------

export const MAX_QUOTE_ROOMS = 30;
export const MAX_PHOTOS_PER_ROOM = 6;

const lengthFt = z.number().positive().max(500).refine(Number.isFinite);
const size = z.object({ widthFt: z.number().positive().max(100), depthFt: z.number().positive().max(100) });

const QuoteAreaEditsSchema = z.object({
  ai: z
    .record(z.string().regex(/^(section|obstacle):\d{1,2}$/), z.union([size, z.object({ removed: z.literal(true) })]))
    .refine((r) => Object.keys(r).length <= 40, "too many edits"),
  manualClosets: z.array(size.extend({ id: z.string().min(1).max(40), label: z.string().trim().min(1).max(40) })).max(10),
});

export const QuoteRoomSchema = z.object({
  name: z.string().trim().min(1).max(80),
  walls: z.object({ longerFt: lengthFt.nullable(), shorterFt: lengthFt.nullable() }),
  /** The analysis exactly as our server returned it, plus our signature over that text. */
  analysis: z.object({ json: z.string().min(2).max(200_000), signature: z.string().min(10).max(200) }).nullable(),
  areaEdits: QuoteAreaEditsSchema.default({ ai: {}, manualClosets: [] }),
  /** Photos the browser will upload for this room after the quote is created. */
  photoCount: z.number().int().min(0).max(MAX_PHOTOS_PER_ROOM),
});
export type QuoteRoomInput = z.infer<typeof QuoteRoomSchema>;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

export const QuoteSubmissionSchema = z
  .object({
    submissionId: z.uuid(),
    customer: z.object({
      name: z.string().trim().min(1, "Please enter your name.").max(120),
      email: optionalText(254).pipe(z.email("Please check your email address.").nullable()),
      phone: optionalText(40).refine((p) => p === null || (p.replace(/\D/g, "").length >= 7 && /^[\d\s()+.\-x]+$/i.test(p)), "Please check your phone number."),
    }),
    message: optionalText(2000),
    productId: z.uuid(),
    rooms: z.array(QuoteRoomSchema).min(1, "Add at least one room.").max(MAX_QUOTE_ROOMS),
    /** True when the customer agreed to share their photos with the company. */
    photoConsent: z.boolean(),
    /** Honeypot: a hidden field real people never fill in. */
    website: z.string().max(500).optional(),
  })
  .refine((s) => s.customer.email !== null || s.customer.phone !== null, {
    message: "Please enter an email address or a phone number so the company can reach you.",
    path: ["customer", "email"],
  })
  .refine((s) => !s.rooms.some((r) => r.photoCount > 0) || s.photoConsent, {
    message: "Please agree to share your photos with the company, or remove the photos.",
    path: ["photoConsent"],
  });
export type QuoteSubmission = z.infer<typeof QuoteSubmissionSchema>;

/** A filled-in honeypot means a bot. */
export const isHoneypotTripped = (raw: unknown): boolean =>
  typeof raw === "object" && raw !== null && typeof (raw as { website?: unknown }).website === "string" && (raw as { website: string }).website.trim() !== "";

/** The first validation problem, as a plain sentence for the customer. */
export function firstIssueMessage(error: z.ZodError): string {
  const custom = error.issues.find((i) => i.code === "custom" || (i.message && !i.message.startsWith("Invalid") && !i.message.startsWith("Too")));
  return custom?.message ?? "Some of the quote details are missing or invalid. Please check the form and try again.";
}
