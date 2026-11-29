"use client";

import { useActionState } from "react";
import { login, type LoginState } from "./actions";

const initial: LoginState = { error: null, email: "" };

export default function LoginForm() {
  const [state, action, pending] = useActionState(login, initial);
  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="text-base font-semibold">Email</span>
        <input
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          className="min-h-12 rounded-xl bg-white px-3 text-lg ring-1 ring-stone-300"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-base font-semibold">Password</span>
        <input name="password" type="password" autoComplete="current-password" required className="min-h-12 rounded-xl bg-white px-3 text-lg ring-1 ring-stone-300" />
      </label>
      {state.error && (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-red-200">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="min-h-12 rounded-xl bg-[var(--brand)] px-4 text-base font-semibold text-[var(--brand-text)] disabled:opacity-60"
      >
        {pending ? "Logging in…" : "Log in"}
      </button>
    </form>
  );
}
