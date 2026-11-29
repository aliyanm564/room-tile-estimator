// Safety net: `npm test` must NEVER call the real Anthropic API.
// - No credentials: any accidental real client hits the missing-key error first.
// - Even if a key sneaks in, the SDK's base URL points at a closed local port.
// Tests use injected fake clients or a fake `fetch` instead.
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ANTHROPIC_MODEL;
process.env.ANTHROPIC_BASE_URL = "http://127.0.0.1:9";

// Same for Supabase: unit tests use in-memory fakes. Point any accidental real client at a closed
// port with obviously fake keys, so nothing can reach the dev project from `npm test`.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_unit_test_fake";
process.env.SUPABASE_SECRET_KEY = "sb_secret_unit_test_fake";
process.env.APP_SIGNING_SECRET = "unit-test-signing-secret-0123456789abcdef";
process.env.CRON_SECRET = "unit-test-cron-secret-0123456789abcdef0123";
delete process.env.SUPABASE_DEV_PROJECT_REF;
