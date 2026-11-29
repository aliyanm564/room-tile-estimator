"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { saveProductAction } from "@/app/company/actions";
import { isDirty, parseProductForm, type FieldErrors, type ProductField, type ProductFormValues } from "@/lib/dashboard/forms";
import { PRODUCT_TYPES, PRODUCT_TYPE_LABELS } from "@/lib/quote/schema";
import { PrimaryButton } from "../common/ui";
import { FormMessage, TextField, Toggle } from "./fields";
import ImageField, { imageChangeArg, uploadAsset, type ImageChange } from "./ImageField";
import { useUnsavedGuard } from "./useUnsavedGuard";

export default function ProductForm({
  companyId,
  productId,
  initial,
  imageUrl,
}: {
  companyId: string;
  productId?: string;
  initial: ProductFormValues;
  imageUrl: string | null;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [image, setImage] = useState<ImageChange>({ kind: "keep" });
  const [errors, setErrors] = useState<FieldErrors<ProductField>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const dirty = !saved && isDirty(initial, values, image.kind !== "keep");
  useUnsavedGuard(dirty);

  const set = <K extends keyof ProductFormValues>(k: K, v: ProductFormValues[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const check = parseProductForm(values);
    if (!check.ok) {
      setErrors(check.errors);
      return;
    }
    setSaving(true);
    let uploaded: string | null = null;
    try {
      if (image.kind === "new") uploaded = await uploadAsset(companyId, "product", image);
    } catch {
      setSaving(false);
      setMessage("The image couldn't be uploaded. Check your connection and try again.");
      return;
    }
    const r = await saveProductAction({ id: productId, values, image: imageChangeArg(image, uploaded) });
    if (r.ok) {
      setSaved(true);
      router.push("/company/flooring");
      return;
    }
    setSaving(false);
    if (r.errors) setErrors(r.errors);
    setMessage(r.message ?? "Please fix the highlighted fields.");
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-5">
      <TextField label="Name" name="name" value={values.name} maxLength={120} error={errors.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Natural Red Oak" />

      <div className="flex flex-col gap-1">
        <label htmlFor="f-type" className="text-base font-semibold">
          Type
        </label>
        <select id="f-type" name="type" value={values.type} onChange={(e) => set("type", e.target.value)} className={`min-h-12 rounded-xl bg-white px-3 text-lg ring-1 ${errors.type ? "ring-red-500" : "ring-stone-300"}`}>
          {PRODUCT_TYPES.map((t) => (
            <option key={t} value={t}>
              {PRODUCT_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        {errors.type && <p className="text-sm text-red-800">{errors.type}</p>}
      </div>

      <TextField label="Size (optional)" name="sizeLabel" value={values.sizeLabel} maxLength={60} error={errors.sizeLabel} onChange={(e) => set("sizeLabel", e.target.value)} placeholder='e.g. 7" x 48" planks' />

      <div className="flex flex-col gap-3 rounded-xl bg-stone-50 p-3 ring-1 ring-stone-200">
        <Toggle name="soldByBox" label="Sold by the box" hint={values.soldByBox ? "Customers buy whole boxes." : "Customers buy exactly the square feet they need."} checked={values.soldByBox} onChange={(v) => set("soldByBox", v)} />
        {values.soldByBox && (
          <TextField label="Square feet per box" name="sqftPerBox" inputMode="decimal" value={values.sqftPerBox} error={errors.sqftPerBox} suffix="sq ft" onChange={(e) => set("sqftPerBox", e.target.value)} />
        )}
      </div>

      <TextField label="Material price" hint="Per square foot, before tax." name="materialPrice" inputMode="decimal" prefix="$" suffix="/ sq ft" value={values.materialPrice} error={errors.materialPrice} onChange={(e) => set("materialPrice", e.target.value)} />
      <TextField label="Installation price (optional)" hint="Per square foot of floor. Leave empty if you don't install." name="installPrice" inputMode="decimal" prefix="$" suffix="/ sq ft" value={values.installPrice} error={errors.installPrice} onChange={(e) => set("installPrice", e.target.value)} />

      <ImageField label="Image" kind="product" currentUrl={imageUrl} change={image} onChange={setImage} />

      <Toggle name="visible" label="Visible to customers" hint={values.visible ? "Customers can choose this flooring." : "Hidden from customers. You can show it again any time."} checked={values.visible} onChange={(v) => set("visible", v)} />

      {message && <FormMessage tone="error">{message}</FormMessage>}
      <PrimaryButton type="submit" disabled={saving}>
        {saving ? "Saving…" : productId ? "Save changes" : "Add flooring"}
      </PrimaryButton>
    </form>
  );
}
