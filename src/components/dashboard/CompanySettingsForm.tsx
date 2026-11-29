"use client";

import { useState } from "react";
import { saveCompanyAction } from "@/app/company/actions";
import { isDirty, parseCompanyForm, type CompanyField, type CompanyFormValues, type FieldErrors } from "@/lib/dashboard/forms";
import { PrimaryButton } from "../common/ui";
import { FormMessage, TextField } from "./fields";
import ImageField, { imageChangeArg, uploadAsset, type ImageChange } from "./ImageField";
import { useUnsavedGuard } from "./useUnsavedGuard";

export default function CompanySettingsForm({ companyId, initial, logoUrl, canEdit }: { companyId: string; initial: CompanyFormValues; logoUrl: string | null; canEdit: boolean }) {
  const [base, setBase] = useState(initial);
  const [values, setValues] = useState(initial);
  const [logo, setLogo] = useState<ImageChange>({ kind: "keep" });
  const [errors, setErrors] = useState<FieldErrors<CompanyField>>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useUnsavedGuard(canEdit && isDirty(base, values, logo.kind !== "keep"));

  const set = (k: keyof CompanyFormValues, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
    setMessage(null);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const check = parseCompanyForm(values);
    if (!check.ok) return setErrors(check.errors);
    setSaving(true);
    setMessage(null);
    let uploaded: string | null = null;
    try {
      if (logo.kind === "new") uploaded = await uploadAsset(companyId, "logo", logo);
    } catch {
      setSaving(false);
      return setMessage({ tone: "error", text: "The logo couldn't be uploaded. Check your connection and try again." });
    }
    const r = await saveCompanyAction({ values, logo: imageChangeArg(logo, uploaded) });
    setSaving(false);
    if (r.ok) {
      setBase(values);
      setLogo({ kind: "keep" });
      return setMessage({ tone: "success", text: "Settings saved." });
    }
    if (r.errors) setErrors(r.errors);
    setMessage({ tone: "error", text: r.message ?? "Please fix the highlighted fields." });
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-5">
      {!canEdit && <FormMessage tone="success">Only the company owner can change these settings. Ask your owner if something needs updating.</FormMessage>}
      <TextField label="Company name" name="name" value={values.name} maxLength={120} disabled={!canEdit} error={errors.name} onChange={(e) => set("name", e.target.value)} />
      <ImageField label="Logo" kind="logo" currentUrl={logoUrl} change={logo} onChange={(c) => (setLogo(c), setMessage(null))} disabled={!canEdit} />
      <TextField label="Contact email" name="contactEmail" type="email" inputMode="email" value={values.contactEmail} disabled={!canEdit} error={errors.contactEmail} onChange={(e) => set("contactEmail", e.target.value)} />
      <TextField label="Contact phone" name="contactPhone" type="tel" inputMode="tel" value={values.contactPhone} disabled={!canEdit} error={errors.contactPhone} onChange={(e) => set("contactPhone", e.target.value)} />
      <TextField
        label="Waste"
        hint="Extra flooring added for cuts and mistakes. 10% is typical."
        name="wastePercent"
        inputMode="decimal"
        suffix="%"
        value={values.wastePercent}
        disabled={!canEdit}
        error={errors.wastePercent}
        onChange={(e) => set("wastePercent", e.target.value)}
      />
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      {canEdit && (
        <PrimaryButton type="submit" disabled={saving}>
          {saving ? "Saving…" : "Save settings"}
        </PrimaryButton>
      )}
    </form>
  );
}
