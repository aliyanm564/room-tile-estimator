"use client";

import { useState } from "react";
import { changePasswordAction } from "@/app/company/actions";
import { MIN_PASSWORD_LENGTH, parsePasswordForm, type FieldErrors, type PasswordField } from "@/lib/dashboard/forms";
import { SecondaryButton } from "../common/ui";
import { FormMessage, TextField } from "./fields";

const EMPTY = { currentPassword: "", newPassword: "", confirmPassword: "" };

export default function PasswordForm() {
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<FieldErrors<PasswordField>>({});
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (k: PasswordField, v: string) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
    setMessage(null);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const check = parsePasswordForm(values);
    if (!check.ok) return setErrors(check.errors);
    setSaving(true);
    const r = await changePasswordAction(values);
    setSaving(false);
    if (r.ok) {
      setValues(EMPTY);
      return setMessage({ tone: "success", text: "Password changed. Use the new one next time you log in." });
    }
    if (r.errors) setErrors(r.errors);
    if (r.message) setMessage({ tone: "error", text: r.message });
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <TextField label="Current password" name="currentPassword" type="password" autoComplete="current-password" value={values.currentPassword} error={errors.currentPassword} onChange={(e) => set("currentPassword", e.target.value)} />
      <TextField label="New password" hint={`At least ${MIN_PASSWORD_LENGTH} characters.`} name="newPassword" type="password" autoComplete="new-password" value={values.newPassword} error={errors.newPassword} onChange={(e) => set("newPassword", e.target.value)} />
      <TextField label="New password again" name="confirmPassword" type="password" autoComplete="new-password" value={values.confirmPassword} error={errors.confirmPassword} onChange={(e) => set("confirmPassword", e.target.value)} />
      {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      <SecondaryButton type="submit" disabled={saving}>
        {saving ? "Changing…" : "Change password"}
      </SecondaryButton>
    </form>
  );
}
