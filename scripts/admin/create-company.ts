// npm run company:create -- --name "Acme Floors" --slug acme-floors [--waste 0.12] [--daily-limit 50]
//   [--email hi@acme.example] [--phone "416 555 0199"] [--inactive]
import { SlugSchema } from "@/lib/quote/schema";
import { admin, args, companyBySlug, fail } from "./_shared";

async function main() {
  const a = args({
    name: { type: "string" },
    slug: { type: "string" },
    waste: { type: "string" },
    "daily-limit": { type: "string" },
    email: { type: "string" },
    phone: { type: "string" },
    inactive: { type: "boolean" },
  });

  if (!a.name || !a.slug) fail('Usage: npm run company:create -- --name "Acme Floors" --slug acme-floors [--waste 0.12] [--daily-limit 50]');
  if (!SlugSchema.safeParse(a.slug).success) fail("The slug must be 3–50 lowercase letters, digits or hyphens (not at the start or end), e.g. acme-floors.");
  const waste = a.waste === undefined ? 0.1 : Number(a.waste);
  if (!(waste >= 0 && waste <= 0.5)) fail("--waste must be a fraction between 0 and 0.5 (e.g. 0.12 for 12%).");
  const limit = a["daily-limit"] === undefined ? 50 : Number(a["daily-limit"]);
  if (!Number.isInteger(limit) || limit < 0 || limit > 10000) fail("--daily-limit must be a whole number from 0 to 10000.");

  const db = admin();
  if (await companyBySlug(db, a.slug)) fail(`A company with the slug "${a.slug}" already exists.`);
  const { data, error } = await db
    .from("companies")
    .insert({ name: a.name.trim(), slug: a.slug, waste_pct: waste, daily_analysis_limit: limit, contact_email: a.email ?? null, contact_phone: a.phone ?? null, active: !a.inactive })
    .select("id, slug, name")
    .single();
  if (error) fail(`Couldn't create the company: ${error.message}`);
  console.log(`✓ Created company "${data.name}" (slug ${data.slug}, id ${data.id}), waste ${(waste * 100).toFixed(1)}%, ${limit} analyses/day.`);
  console.log(`  Customer link path: /c/${data.slug}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
