"use server";
// Dashboard server actions. Inputs are untrusted: everything is re-validated here with the same
// rules as the forms. All database access uses the logged-in user's session (RLS decides).
import { refresh } from "next/cache";
import * as z from "zod/v4";
import {
  changePassword,
  createProduct,
  DashboardError,
  deleteProduct,
  discardUpload,
  moveProduct,
  QuoteStatusSchema,
  setProductVisible,
  setQuoteStatus,
  updateCompany,
  updateProduct,
} from "@/lib/dashboard/data";
import { parseCompanyForm, parsePasswordForm, parseProductForm, type CompanyField, type FieldErrors, type PasswordField, type ProductField } from "@/lib/dashboard/forms";
import { requireCompany, getDashboard } from "@/lib/dashboard/session";

export type ActionResult<K extends string = string> = { ok: true; id?: string } | { ok: false; message?: string; errors?: FieldErrors<K> };

function failure(e: unknown, where: string): { ok: false; message: string } {
  if (e instanceof DashboardError) {
    if (e.message !== e.userMessage) console.error(`[dashboard] ${where}: ${e.message}`);
    return { ok: false, message: e.userMessage };
  }
  console.error(`[dashboard] ${where}: unexpected`, e);
  return { ok: false, message: "Something went wrong. Please try again." };
}

const ImageArg = z.union([z.string().min(1).max(300), z.null()]).optional();
const IdArg = z.uuid();

const ProductValues = z.object({
  name: z.string().max(500),
  type: z.string().max(50),
  sizeLabel: z.string().max(500),
  soldByBox: z.boolean(),
  sqftPerBox: z.string().max(50),
  materialPrice: z.string().max(50),
  installPrice: z.string().max(50),
  visible: z.boolean(),
});

export async function saveProductAction(arg: { id?: string; values: unknown; image?: string | null }): Promise<ActionResult<ProductField>> {
  const id = arg.id === undefined ? undefined : IdArg.safeParse(arg.id);
  const values = ProductValues.safeParse(arg.values);
  const image = ImageArg.safeParse(arg.image);
  if ((id && !id.success) || !values.success || !image.success) return { ok: false, message: "Something in the form isn't valid. Reload the page and try again." };
  const parsed = parseProductForm(values.data);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const { db, ctx } = await requireCompany();
  try {
    let savedId: string;
    if (id) {
      await updateProduct(db, ctx.company.id, id.data, parsed.data, image.data);
      savedId = id.data;
    } else {
      savedId = await createProduct(db, ctx.company.id, parsed.data, image.data ?? null);
    }
    refresh();
    return { ok: true, id: savedId };
  } catch (e) {
    if (typeof image.data === "string") await discardUpload(db, ctx.company.id, image.data);
    return failure(e, "saveProduct");
  }
}

export async function setProductVisibleAction(id: string, visible: boolean): Promise<ActionResult> {
  if (!IdArg.safeParse(id).success || typeof visible !== "boolean") return { ok: false, message: "Invalid request." };
  const { db, ctx } = await requireCompany();
  try {
    await setProductVisible(db, ctx.company.id, id, visible);
    refresh();
    return { ok: true };
  } catch (e) {
    return failure(e, "setProductVisible");
  }
}

export async function moveProductAction(id: string, direction: "up" | "down"): Promise<ActionResult> {
  if (!IdArg.safeParse(id).success || (direction !== "up" && direction !== "down")) return { ok: false, message: "Invalid request." };
  const { db, ctx } = await requireCompany();
  try {
    await moveProduct(db, ctx.company.id, id, direction);
    refresh();
    return { ok: true };
  } catch (e) {
    return failure(e, "moveProduct");
  }
}

export async function deleteProductAction(id: string): Promise<ActionResult> {
  if (!IdArg.safeParse(id).success) return { ok: false, message: "Invalid request." };
  const { db, ctx } = await requireCompany();
  try {
    await deleteProduct(db, ctx.company.id, id);
    refresh();
    return { ok: true };
  } catch (e) {
    return failure(e, "deleteProduct");
  }
}

/** Removes an uploaded file that ended up unused (e.g. the user picked another image). */
export async function discardUploadAction(path: string): Promise<void> {
  if (typeof path !== "string" || path.length > 300) return;
  const { db, ctx } = await requireCompany();
  await discardUpload(db, ctx.company.id, path);
}

const CompanyValues = z.object({ name: z.string().max(500), contactEmail: z.string().max(500), contactPhone: z.string().max(500), wastePercent: z.string().max(50) });

export async function saveCompanyAction(arg: { values: unknown; logo?: string | null }): Promise<ActionResult<CompanyField>> {
  const values = CompanyValues.safeParse(arg.values);
  const logo = ImageArg.safeParse(arg.logo);
  if (!values.success || !logo.success) return { ok: false, message: "Something in the form isn't valid. Reload the page and try again." };
  const parsed = parseCompanyForm(values.data);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const { db, ctx } = await requireCompany();
  if (ctx.role !== "owner") {
    if (typeof logo.data === "string") await discardUpload(db, ctx.company.id, logo.data);
    return { ok: false, message: "Only the company owner can change these settings." };
  }
  try {
    await updateCompany(db, ctx.company, parsed.data, logo.data);
    refresh();
    return { ok: true };
  } catch (e) {
    if (typeof logo.data === "string") await discardUpload(db, ctx.company.id, logo.data);
    return failure(e, "saveCompany");
  }
}

const PasswordValues = z.object({ currentPassword: z.string().max(200), newPassword: z.string().max(200), confirmPassword: z.string().max(200) });

export async function changePasswordAction(values: unknown): Promise<ActionResult<PasswordField>> {
  const v = PasswordValues.safeParse(values);
  if (!v.success) return { ok: false, message: "Something in the form isn't valid. Reload the page and try again." };
  const parsed = parsePasswordForm(v.data);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  const { db, email } = await getDashboard();
  try {
    await changePassword(db, email, parsed.data.currentPassword, parsed.data.newPassword);
    return { ok: true };
  } catch (e) {
    const f = failure(e, "changePassword");
    return f.message === "Your current password isn't right." ? { ok: false, errors: { currentPassword: f.message } } : f;
  }
}

export async function setQuoteStatusAction(id: string, status: string): Promise<ActionResult> {
  const s = QuoteStatusSchema.safeParse(status);
  if (!IdArg.safeParse(id).success || !s.success) return { ok: false, message: "Invalid request." };
  const { db, ctx } = await requireCompany();
  try {
    await setQuoteStatus(db, ctx.company.id, id, s.data);
    refresh();
    return { ok: true };
  } catch (e) {
    return failure(e, "setQuoteStatus");
  }
}
