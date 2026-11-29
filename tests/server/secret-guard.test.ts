// The Supabase secret key (bypasses RLS) and the Anthropic key must never reach browser code.
// `next build` already fails if a Client Component imports a "server-only" module; this test also
// walks the import graph of every "use client" file so a mistake shows up in `npm test`.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const SRC = join(ROOT, "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : [];
  });
}

function resolveImport(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  else return null; // package
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(cand) && statSync(cand).isFile()) return cand;
  }
  return null;
}

/** Runtime imports only (`import type` is erased and never reaches the bundle). */
function importsOf(file: string): string[] {
  const src = readFileSync(file, "utf8");
  const specs = [...src.matchAll(/^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?["']([^"']+)["']/gm)].map((m) => m[1]);
  return specs.map((s) => resolveImport(file, s)).filter((p): p is string => p !== null);
}

const SERVER_ONLY_MODULES = [
  "src/lib/supabase/admin.ts",
  "src/lib/supabase/admin-core.ts",
  "src/lib/supabase/server.ts",
  "src/lib/server/deps.ts",
  "src/lib/server/repo.ts",
  "src/lib/server/signing.ts",
  "src/lib/ai/index.ts",
  "src/lib/ai/anthropic.ts",
];

describe("secret keys stay on the server", () => {
  const all = files(SRC);
  const clientEntries = all.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));

  it("no Client Component can reach the secret-key client or other server-only modules", () => {
    expect(clientEntries.length).toBeGreaterThan(5); // sanity: the scan found the client components
    const reachable = new Map<string, string>(); // module → the client entry that reaches it
    for (const entry of clientEntries) {
      const stack = [entry];
      const seen = new Set<string>();
      while (stack.length) {
        const f = stack.pop()!;
        if (seen.has(f)) continue;
        seen.add(f);
        // A "use server" module imported by client code becomes a server-action reference; its code
        // (and its imports) never ship to the browser, so the walk stops there.
        if (f !== entry && /^\s*["']use server["']/.test(readFileSync(f, "utf8"))) continue;
        if (!reachable.has(f)) reachable.set(f, entry);
        stack.push(...importsOf(f));
      }
    }
    const leaks = SERVER_ONLY_MODULES.filter((m) => reachable.has(join(ROOT, m))).map((m) => `${m} ← ${relative(ROOT, reachable.get(join(ROOT, m))!)}`);
    expect(leaks).toEqual([]);
  });

  it("the Next.js secret-key modules are marked server-only", () => {
    for (const m of ["src/lib/supabase/admin.ts", "src/lib/supabase/server.ts", "src/lib/server/deps.ts"]) {
      expect(readFileSync(join(ROOT, m), "utf8"), m).toMatch(/^import "server-only";$/m);
    }
  });

  it("no secret is ever given a NEXT_PUBLIC_ name", () => {
    const sources = [...all, join(ROOT, ".env.example")].filter(existsSync).map((f) => readFileSync(f, "utf8")).join("\n");
    const publicNames = new Set([...sources.matchAll(/NEXT_PUBLIC_[A-Z0-9_]+/g)].map((m) => m[0]));
    expect([...publicNames].filter((n) => /SECRET|SERVICE|PASSWORD|ANTHROPIC|CRON|SIGNING/.test(n))).toEqual([]);
    expect(publicNames.has("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY")).toBe(true);
  });
});
