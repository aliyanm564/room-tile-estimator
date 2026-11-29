// Dashboard form validation (shared by the browser, for errors next to fields, and the server
// actions, which re-validate everything). Rules match the database constraints in
// supabase/migrations/20261129120000_core_schema.sql.
import * as z from "zod/v4";
import { PRODUCT_TYPES, type ProductType } from "@/lib/quote/schema";

export type FieldErrors<K extends string> = Partial<Record<K, string>>;
export type FormResult<T, K extends string> = { ok: true; data: T } | { ok: false; errors: FieldErrors<K> };

/** "4.99" → 4.99. Dollars and cents only (the DB stores 2 decimals; never round silently). */
function moneyField(label: string, { required }: { required: boolean }) {
  return z
    .string()
    .trim()
    .transform((s) => s.replace(/^\$/, "").replace(/,/g, ""))
    .superRefine((s, ctx) => {
      if (s === "") {
        if (required) ctx.addIssue({ code: "custom", message: `Enter the ${label}.` });
        return;
      }
      if (!/^\d+(\.\d{1,2})?$/.test(s)) ctx.addIssue({ code: "custom", message: "Enter dollars and cents, like 4.99." });
      else if (Number(s) <= 0) ctx.addIssue({ code: "custom", message: "The price must be more than $0." });
      else if (Number(s) > 10000) ctx.addIssue({ code: "custom", message: "That price looks too high. Check it." });
    })
    .transform((s) => (s === "" ? null : Number(s)));
}

export const PRODUCT_FIELDS = ["name", "type", "sizeLabel", "soldByBox", "sqftPerBox", "materialPrice", "installPrice", "visible"] as const;
export type ProductField = (typeof PRODUCT_FIELDS)[number];

export interface ProductFormValues {
  name: string;
  type: string;
  sizeLabel: string;
  soldByBox: boolean;
  sqftPerBox: string;
  materialPrice: string;
  installPrice: string;
  visible: boolean;
}

export interface ProductInput {
  name: string;
  type: ProductType;
  sizeLabel: string | null;
  sqftPerBox: number | null;
  materialPricePerSqft: number;
  installPricePerSqft: number | null;
  active: boolean;
}

const ProductFormSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name.").max(120, "Keep the name under 120 characters."),
    type: z.enum(PRODUCT_TYPES, { message: "Choose a type." }),
    sizeLabel: z.string().trim().max(60, "Keep the size under 60 characters."),
    soldByBox: z.boolean(),
    sqftPerBox: z.string().trim(),
    materialPrice: moneyField("material price", { required: true }),
    installPrice: moneyField("installation price", { required: false }),
    visible: z.boolean(),
  })
  .superRefine((v, ctx) => {
    if (!v.soldByBox) return;
    const s = v.sqftPerBox;
    if (s === "") ctx.addIssue({ code: "custom", path: ["sqftPerBox"], message: "Enter the square feet in one box." });
    else if (!/^\d+(\.\d{1,2})?$/.test(s) || Number(s) <= 0) ctx.addIssue({ code: "custom", path: ["sqftPerBox"], message: "Enter a number more than 0, like 20 or 23.4." });
    else if (Number(s) > 1000) ctx.addIssue({ code: "custom", path: ["sqftPerBox"], message: "That box size looks too big. Check it." });
  });

function fieldErrors<K extends string>(error: z.ZodError): FieldErrors<K> {
  const out: FieldErrors<K> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form") as K;
    out[key] ??= issue.message;
  }
  return out;
}

export function parseProductForm(values: ProductFormValues): FormResult<ProductInput, ProductField> {
  const r = ProductFormSchema.safeParse(values);
  if (!r.success) return { ok: false, errors: fieldErrors<ProductField>(r.error) };
  const v = r.data;
  return {
    ok: true,
    data: {
      name: v.name,
      type: v.type,
      sizeLabel: v.sizeLabel || null,
      sqftPerBox: v.soldByBox ? Number(v.sqftPerBox) : null,
      materialPricePerSqft: v.materialPrice!,
      installPricePerSqft: v.installPrice,
      active: v.visible,
    },
  };
}

// ---- Company settings ------------------------------------------------------------------------

export const COMPANY_FIELDS = ["name", "contactEmail", "contactPhone", "wastePercent"] as const;
export type CompanyField = (typeof COMPANY_FIELDS)[number];

export interface CompanyFormValues {
  name: string;
  contactEmail: string;
  contactPhone: string;
  /** As shown to the user, e.g. "10" for 10%. */
  wastePercent: string;
}

export interface CompanyInput {
  name: string;
  contactEmail: string | null;
  contactPhone: string | null;
  /** Fraction, e.g. 0.1. */
  wastePct: number;
}

const CompanyFormSchema = z.object({
  name: z.string().trim().min(1, "Enter your company name.").max(120, "Keep the name under 120 characters."),
  contactEmail: z
    .string()
    .trim()
    .max(254)
    .refine((s) => s === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s), "Check the email address."),
  contactPhone: z
    .string()
    .trim()
    .refine((s) => s === "" || (s.length >= 7 && s.length <= 40 && s.replace(/\D/g, "").length >= 7 && /^[\d\s()+.\-x]+$/i.test(s)), "Check the phone number."),
  wastePercent: z
    .string()
    .trim()
    .transform((s) => s.replace(/%$/, "").trim())
    .refine((s) => /^\d+(\.\d)?$/.test(s), "Enter a percentage, like 10.")
    .refine((s) => Number(s) <= 50, "Waste can't be more than 50%."),
});

export function parseCompanyForm(values: CompanyFormValues): FormResult<CompanyInput, CompanyField> {
  const r = CompanyFormSchema.safeParse(values);
  if (!r.success) return { ok: false, errors: fieldErrors<CompanyField>(r.error) };
  const v = r.data;
  return {
    ok: true,
    data: {
      name: v.name,
      contactEmail: v.contactEmail ? v.contactEmail.toLowerCase() : null,
      contactPhone: v.contactPhone || null,
      // Percent with one decimal → fraction with 3 decimals (the DB column is numeric(4,3)).
      wastePct: Math.round(Number(v.wastePercent) * 10) / 1000,
    },
  };
}

/** 0.1 → "10", 0.125 → "12.5". */
export const wasteToPercentText = (pct: number) => String(Math.round(pct * 1000) / 10);

// ---- Password --------------------------------------------------------------------------------

export const MIN_PASSWORD_LENGTH = 10;
export type PasswordField = "currentPassword" | "newPassword" | "confirmPassword";

const PasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password."),
    newPassword: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`)
      .max(72, "Keep it under 72 characters."),
    confirmPassword: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.confirmPassword !== v.newPassword) ctx.addIssue({ code: "custom", path: ["confirmPassword"], message: "The two new passwords don't match." });
    if (v.newPassword && v.newPassword === v.currentPassword) ctx.addIssue({ code: "custom", path: ["newPassword"], message: "Choose a password different from your current one." });
  });

export function parsePasswordForm(values: Record<PasswordField, string>): FormResult<{ currentPassword: string; newPassword: string }, PasswordField> {
  const r = PasswordSchema.safeParse(values);
  if (!r.success) return { ok: false, errors: fieldErrors<PasswordField>(r.error) };
  return { ok: true, data: { currentPassword: r.data.currentPassword, newPassword: r.data.newPassword } };
}

// ---- Unsaved changes ---------------------------------------------------------------------------

/** True when any field differs from what was loaded (strings compared trimmed). */
export function isDirty<T extends object>(initial: T, current: T, extra = false): boolean {
  if (extra) return true;
  for (const k of Object.keys(initial) as (keyof T)[]) {
    const a = initial[k];
    const b = current[k];
    if (typeof a === "string" && typeof b === "string" ? a.trim() !== b.trim() : a !== b) return true;
  }
  return false;
}
