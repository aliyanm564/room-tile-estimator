import { describe, expect, it } from "vitest";
import { isDirty, parseCompanyForm, parsePasswordForm, parseProductForm, wasteToPercentText, type ProductFormValues } from "@/lib/dashboard/forms";

const product = (over: Partial<ProductFormValues> = {}): ProductFormValues => ({
  name: "Natural Oak",
  type: "hardwood",
  sizeLabel: "",
  soldByBox: true,
  sqftPerBox: "20",
  materialPrice: "4.99",
  installPrice: "",
  visible: true,
  ...over,
});

describe("product form", () => {
  it("valid input becomes database values", () => {
    const r = parseProductForm(product({ sizeLabel: ' 5" x 48" ', installPrice: "$3.50" }));
    expect(r).toEqual({
      ok: true,
      data: { name: "Natural Oak", type: "hardwood", sizeLabel: '5" x 48"', sqftPerBox: 20, materialPricePerSqft: 4.99, installPricePerSqft: 3.5, active: true },
    });
  });

  it("sold by the sq ft: box size not needed and stored as null", () => {
    const r = parseProductForm(product({ soldByBox: false, sqftPerBox: "" }));
    expect(r.ok && r.data.sqftPerBox).toBeNull();
  });

  it("errors are reported per field, in plain language", () => {
    const r = parseProductForm(product({ name: " ", soldByBox: true, sqftPerBox: "", materialPrice: "", installPrice: "abc" }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual({
      name: "Enter a name.",
      sqftPerBox: "Enter the square feet in one box.",
      materialPrice: "Enter the material price.",
      installPrice: "Enter dollars and cents, like 4.99.",
    });
  });

  it("matches the database rules: prices > 0, at most 2 decimals; box size > 0", () => {
    const err = (over: Partial<ProductFormValues>) => {
      const r = parseProductForm(product(over));
      return r.ok ? null : r.errors;
    };
    expect(err({ materialPrice: "0" })?.materialPrice).toBe("The price must be more than $0.");
    expect(err({ materialPrice: "4.999" })?.materialPrice).toBe("Enter dollars and cents, like 4.99.");
    expect(err({ materialPrice: "-2" })?.materialPrice).toBeDefined();
    expect(err({ installPrice: "0.00" })?.installPrice).toBe("The price must be more than $0.");
    expect(err({ sqftPerBox: "0" })?.sqftPerBox).toBeDefined();
    expect(err({ sqftPerBox: "23.4" })).toBeNull();
    expect(err({ type: "marble" })?.type).toBe("Choose a type.");
    expect(err({ name: "x".repeat(121) })?.name).toMatch(/under 120/);
  });
});

describe("company form", () => {
  const company = { name: "Acme Floors", contactEmail: "Hi@Acme.example", contactPhone: "416 555 0199", wastePercent: "12.5" };

  it("waste is entered as a percentage and stored as a fraction", () => {
    expect(parseCompanyForm(company)).toEqual({ ok: true, data: { name: "Acme Floors", contactEmail: "hi@acme.example", contactPhone: "416 555 0199", wastePct: 0.125 } });
    expect(parseCompanyForm({ ...company, wastePercent: "10%" })).toMatchObject({ ok: true, data: { wastePct: 0.1 } });
    expect(wasteToPercentText(0.1)).toBe("10");
    expect(wasteToPercentText(0.125)).toBe("12.5");
  });

  it("rejects bad waste, email and phone; blank contact fields become null", () => {
    const r = parseCompanyForm({ ...company, wastePercent: "60", contactEmail: "nope", contactPhone: "call" });
    expect(r.ok ? null : r.errors).toEqual({ wastePercent: "Waste can't be more than 50%.", contactEmail: "Check the email address.", contactPhone: "Check the phone number." });
    expect(parseCompanyForm({ ...company, contactEmail: "", contactPhone: "" })).toMatchObject({ ok: true, data: { contactEmail: null, contactPhone: null } });
    expect(parseCompanyForm({ ...company, name: "" }).ok).toBe(false);
  });
});

describe("password form", () => {
  it("needs the current password, ≥ 10 characters, matching confirmation, and a change", () => {
    const err = (v: { currentPassword: string; newPassword: string; confirmPassword: string }) => {
      const r = parsePasswordForm(v);
      return r.ok ? null : r.errors;
    };
    expect(err({ currentPassword: "", newPassword: "longenough1", confirmPassword: "longenough1" })).toEqual({ currentPassword: "Enter your current password." });
    expect(err({ currentPassword: "old", newPassword: "short", confirmPassword: "short" })).toEqual({ newPassword: "Use at least 10 characters." });
    expect(err({ currentPassword: "old", newPassword: "longenough1", confirmPassword: "longenough2" })).toEqual({ confirmPassword: "The two new passwords don't match." });
    expect(err({ currentPassword: "samesame123", newPassword: "samesame123", confirmPassword: "samesame123" })?.newPassword).toMatch(/different/);
    expect(err({ currentPassword: "old", newPassword: "longenough1", confirmPassword: "longenough1" })).toBeNull();
  });
});

describe("unsaved-changes guard", () => {
  it("dirty only when something actually changed (whitespace-only edits don't count)", () => {
    const initial = product();
    expect(isDirty(initial, { ...initial })).toBe(false);
    expect(isDirty(initial, { ...initial, name: "Natural Oak  " })).toBe(false);
    expect(isDirty(initial, { ...initial, name: "Natural Oak 2" })).toBe(true);
    expect(isDirty(initial, { ...initial, visible: false })).toBe(true);
    expect(isDirty(initial, { ...initial }, true)).toBe(true); // e.g. a new image was picked
  });
});
