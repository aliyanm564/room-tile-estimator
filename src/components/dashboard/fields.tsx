"use client";

import type { InputHTMLAttributes, ReactNode } from "react";

/** A labelled text input with its error shown right under it. */
export function TextField({
  label,
  hint,
  error,
  prefix,
  suffix,
  ...input
}: { label: string; hint?: ReactNode; error?: string; prefix?: string; suffix?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = input.id ?? `f-${input.name}`;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-base font-semibold">
        {label}
      </label>
      {hint && <p className="text-sm text-stone-600">{hint}</p>}
      <div className={`flex min-h-12 items-center rounded-xl bg-white ring-1 ${error ? "ring-red-500" : "ring-stone-300"} focus-within:ring-2 focus-within:ring-blue-600`}>
        {prefix && <span className="pl-3 text-base text-stone-600">{prefix}</span>}
        <input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          {...input}
          className="min-h-12 w-full min-w-0 flex-1 rounded-xl bg-transparent px-3 text-lg outline-none disabled:text-stone-500"
        />
        {suffix && <span className="pr-3 text-base text-stone-600">{suffix}</span>}
      </div>
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}

/** An on/off switch with a label and an optional one-line explanation. */
export function Toggle({ label, hint, checked, onChange, disabled, name }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; name: string }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-4">
      <span>
        <span className="block text-base font-semibold">{label}</span>
        {hint && <span className="block text-sm text-stone-600">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" name={name} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span
        aria-hidden
        className="relative h-8 w-14 shrink-0 rounded-full bg-stone-300 transition-colors peer-checked:bg-[var(--brand)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-blue-600 after:absolute after:left-1 after:top-1 after:h-6 after:w-6 after:rounded-full after:bg-white after:transition-transform peer-checked:after:translate-x-6"
      />
    </label>
  );
}

export function FormMessage({ tone, children }: { tone: "error" | "success"; children: ReactNode }) {
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-xl p-3 text-sm ring-1 ${tone === "error" ? "bg-red-50 text-red-900 ring-red-200" : "bg-emerald-50 text-emerald-950 ring-emerald-200"}`}>
      {children}
    </p>
  );
}
