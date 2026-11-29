// Vitest stand-in for the "server-only" package (which throws outside Next's server runtime).
// The real guard is enforced by `next build` and by tests/server/secret-guard.test.ts.
export {};
