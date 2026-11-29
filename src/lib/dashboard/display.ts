// Plain-language display helpers for the dashboard (no jargon: "Hidden from customers", not "inactive").
import { formatCurrency, formatNumber } from "@/lib/format";
import { PRODUCT_TYPE_LABELS, type ProductType } from "@/lib/quote/schema";

export type QuoteStatus = "new" | "contacted" | "closed";
export const QUOTE_STATUSES: QuoteStatus[] = ["new", "contacted", "closed"];
export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = { new: "New", contacted: "Contacted", closed: "Closed" };

export const typeLabel = (t: ProductType) => PRODUCT_TYPE_LABELS[t];

/** "$4.49 / sq ft" or "$4.49 / sq ft + $6.50 install". */
export function formatPricePerSqft(material: number, install: number | null): string {
  const m = `${formatCurrency(material)} / sq ft`;
  return install === null ? m : `${m} + ${formatCurrency(install)} install`;
}

/** "Sold by the box (20 sq ft)" or "Sold by the sq ft". */
export function soldByLabel(sqftPerBox: number | null): string {
  return sqftPerBox === null ? "Sold by the sq ft" : `Sold by the box (${formatNumber(sqftPerBox, 2)} sq ft)`;
}

export type PhotosStatus = "none" | "uploading" | "complete" | "incomplete";

/** "3 photos", "Some photos missing", "Photos deleted", "Photos uploading", "No photos". */
export function photoStatusLabel(q: { photos_status: PhotosStatus; expected_photo_count: number; photos_delete_after: string | null }, now: Date): string {
  if (q.expected_photo_count === 0 || q.photos_status === "none") return "No photos";
  if (q.photos_delete_after && new Date(q.photos_delete_after).getTime() <= now.getTime()) return "Photos deleted";
  if (q.photos_status === "incomplete") return "Some photos missing";
  if (q.photos_status === "uploading") return "Photos uploading";
  return `${q.expected_photo_count} photo${q.expected_photo_count === 1 ? "" : "s"}`;
}

/** "Nov 29, 2026" in Canadian English. */
export const formatDate = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "short", day: "numeric" });
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString("en-CA", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** "tel:" link from a typed phone number (digits and a leading +). */
export const telHref = (phone: string) => `tel:${phone.trim().startsWith("+") ? "+" : ""}${phone.replace(/\D/g, "")}`;
