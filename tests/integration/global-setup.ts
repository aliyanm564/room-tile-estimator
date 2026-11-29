// Sweeps leftovers from earlier (possibly crashed) runs before and after the suite.
import { loadIntegrationEnv } from "./env";

export async function setup() {
  loadIntegrationEnv();
  const { sweepTestData } = await import("./helpers");
  const n = await sweepTestData();
  if (n.companies || n.users) console.log(`[integration] swept leftovers: ${n.companies} companies, ${n.users} users`);
}

export async function teardown() {
  const { sweepTestData } = await import("./helpers");
  const n = await sweepTestData();
  console.log(`[integration] cleaned up ${n.companies} test companies, ${n.users} test users, ${n.files} files`);
}
