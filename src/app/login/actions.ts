"use server";

import { redirect } from "next/navigation";
import * as z from "zod/v4";
import { createServerSupabase } from "@/lib/supabase/server";

export type LoginState = { error: string | null; email: string };

const LoginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

export async function login(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  const parsed = LoginSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) return { error: "Enter your email address and password.", email };

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Same message for unknown email and wrong password (don't reveal which accounts exist).
    return { error: "That email and password don't match an account. Check them and try again.", email };
  }
  redirect("/company/quotes");
}

export async function logout(): Promise<void> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/login");
}
