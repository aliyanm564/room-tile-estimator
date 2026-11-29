// Environment for Supabase and the server routes, validated with Zod (fails with a clear message).
//
// Browser-safe (NEXT_PUBLIC_*): the project URL and the PUBLISHABLE key (RLS applies to it).
// Server-only: SUPABASE_SECRET_KEY (bypasses RLS), APP_SIGNING_SECRET, CRON_SECRET, ANTHROPIC_API_KEY.
// Never add a NEXT_PUBLIC_ prefix to a secret: Next inlines NEXT_PUBLIC_* values into the browser bundle.

import * as z from "zod/v4";

const PublicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url({ message: "NEXT_PUBLIC_SUPABASE_URL must be your project URL, e.g. https://<ref>.supabase.co" }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .startsWith("sb_publishable_", { message: "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_…)" }),
});

const intFromEnv = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v.trim() === "" ? fallback : Number(v)))
    .pipe(z.number().int().min(0).max(1_000_000));

const ServerEnvSchema = PublicEnvSchema.extend({
  SUPABASE_SECRET_KEY: z
    .string()
    .startsWith("sb_secret_", { message: "SUPABASE_SECRET_KEY must be a secret key (sb_secret_…), never the publishable key" }),
  APP_SIGNING_SECRET: z.string().min(32, { message: "APP_SIGNING_SECRET must be at least 32 characters (openssl rand -hex 32)" }),
  RATE_LIMIT_IP_ANALYSES_PER_HOUR: intFromEnv(20),
  RATE_LIMIT_GLOBAL_ANALYSES_PER_DAY: intFromEnv(100),
  RATE_LIMIT_IP_QUOTES_PER_HOUR: intFromEnv(5),
});

export type PublicEnv = { url: string; publishableKey: string };
export type ServerEnv = PublicEnv & {
  secretKey: string;
  signingSecret: string;
  limits: { ipAnalysesPerHour: number; globalAnalysesPerDay: number; ipQuotesPerHour: number };
};

export class EnvError extends Error {}

/**
 * The demo company (gets the "Try with a sample home" button and may receive sample-home quotes).
 * Not a secret. Defaults to the seeded "demo-flooring".
 */
export function demoCompanySlug(env: Record<string, string | undefined> = process.env): string {
  const v = env.DEMO_COMPANY_SLUG?.trim();
  return v && /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(v) ? v : "demo-flooring";
}

function format(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".") || "env"}: ${i.message}`).join("\n");
}

/**
 * NEXT_PUBLIC_* must be referenced literally (process.env.NEXT_PUBLIC_X) for Next to inline them
 * into the browser bundle, so they're read one by one here.
 */
export function publicEnv(): PublicEnv {
  const r = PublicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  if (!r.success) throw new EnvError(`Supabase isn't configured (see README → Supabase setup):\n${format(r.error)}`);
  return { url: r.data.NEXT_PUBLIC_SUPABASE_URL, publishableKey: r.data.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY };
}

export function serverEnv(env: NodeJS.ProcessEnv = process.env): ServerEnv {
  if (typeof window !== "undefined") throw new EnvError("serverEnv() must never run in the browser.");
  const r = ServerEnvSchema.safeParse(env);
  if (!r.success) throw new EnvError(`Server environment is incomplete (see README → Supabase setup):\n${format(r.error)}`);
  const d = r.data;
  return {
    url: d.NEXT_PUBLIC_SUPABASE_URL,
    publishableKey: d.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    secretKey: d.SUPABASE_SECRET_KEY,
    signingSecret: d.APP_SIGNING_SECRET,
    limits: {
      ipAnalysesPerHour: d.RATE_LIMIT_IP_ANALYSES_PER_HOUR,
      globalAnalysesPerDay: d.RATE_LIMIT_GLOBAL_ANALYSES_PER_DAY,
      ipQuotesPerHour: d.RATE_LIMIT_IP_QUOTES_PER_HOUR,
    },
  };
}
