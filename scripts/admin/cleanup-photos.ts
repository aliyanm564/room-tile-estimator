// npm run photos:cleanup: deletes quote photos past their 30-day retention (through the Storage API),
// marks stalled uploads "some photos missing", purges old rate-limit rows. Safe to run any time.
import { runCleanup } from "@/lib/server/cleanup";
import { admin } from "./_shared";

async function main() {
  const report = await runCleanup(admin(), new Date());
  console.log(JSON.stringify(report));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
