// npm run seed:demo [-- --owner-email demo@example.com [--password …]]
// Creates/updates "Demo Flooring Co." (slug demo-flooring) with 6 FICTIONAL products. Safe to re-run:
// matches the company by slug and products by name, and updates them in place.
import { admin, args, companyBySlug, fail, findUserByEmail, generatePassword } from "./_shared";
const DEMO_SLUG = "demo-flooring";

// Fictional names; plausible Canadian prices (CAD per sq ft). Not real products or quotes.
interface DemoProduct {
  name: string;
  type: "hardwood" | "engineered" | "laminate" | "lvp" | "tile" | "carpet" | "other";
  size_label: string;
  sqft_per_box: number | null;
  material_price_per_sqft: number;
  install_price_per_sqft: number | null;
}

const PRODUCTS: DemoProduct[] = [
  { name: "Lakeshore Natural Red Oak", type: "hardwood", size_label: '3¼" strip, random lengths', sqft_per_box: 20, material_price_per_sqft: 6.49, install_price_per_sqft: 3.25 },
  { name: "Harbour Grey Engineered Oak", type: "engineered", size_label: '7" x 72"', sqft_per_box: 26, material_price_per_sqft: 7.29, install_price_per_sqft: 3.5 },
  { name: "Cedar Ridge Laminate, Driftwood", type: "laminate", size_label: '7½" x 50"', sqft_per_box: 23.4, material_price_per_sqft: 2.79, install_price_per_sqft: 2.25 },
  { name: "Stonebrook Vinyl Plank, Coastal Ash", type: "lvp", size_label: '9" x 60"', sqft_per_box: 22.5, material_price_per_sqft: 3.99, install_price_per_sqft: 2.5 },
  { name: "Marbella Porcelain Tile, Ivory", type: "tile", size_label: '12" x 24"', sqft_per_box: 15.5, material_price_per_sqft: 4.49, install_price_per_sqft: 6.5 },
  { name: "Northfield Plush Carpet, Oat", type: "carpet", size_label: "12 ft roll", sqft_per_box: null, material_price_per_sqft: 3.25, install_price_per_sqft: 1.75 },
];

async function main() {
  const a = args({ "owner-email": { type: "string" }, password: { type: "string" } });
  const db = admin();

  let company = await companyBySlug(db, DEMO_SLUG);
  const fields = { name: "Demo Flooring Co.", waste_pct: 0.1, daily_analysis_limit: 50, contact_email: "hello@demo-flooring.example", contact_phone: "555-0100", active: true };
  if (company) {
    const { error } = await db.from("companies").update(fields).eq("id", company.id);
    if (error) fail(`Couldn't update the demo company: ${error.message}`);
  } else {
    const { data, error } = await db.from("companies").insert({ slug: DEMO_SLUG, ...fields }).select("id, slug, name, active").single();
    if (error) fail(`Couldn't create the demo company: ${error.message}`);
    company = data;
  }

  const { data: existing, error: listError } = await db.from("products").select("id, name").eq("company_id", company!.id);
  if (listError) fail(`Couldn't read demo products: ${listError.message}`);
  for (const [i, p] of PRODUCTS.entries()) {
    const row: Record<string, unknown> = { ...p, company_id: company!.id, sort_order: i, active: true };
    const match = existing?.find((e) => e.name === p.name);
    const { error } = match ? await db.from("products").update(row).eq("id", match.id) : await db.from("products").insert(row);
    if (error) fail(`Couldn't save "${p.name}": ${error.message}`);
  }
  console.log(`✓ Demo company "${fields.name}" (slug ${DEMO_SLUG}) with ${PRODUCTS.length} products.`);

  if (a["owner-email"]) {
    let user = await findUserByEmail(db, a["owner-email"]);
    let password: string | null = null;
    if (!user) {
      password = a.password ?? generatePassword();
      const { data, error } = await db.auth.admin.createUser({ email: a["owner-email"], password, email_confirm: true });
      if (error) fail(`Couldn't create the demo user: ${error.message}`);
      user = data.user;
    }
    const { error } = await db.from("company_members").upsert({ company_id: company!.id, user_id: user!.id, role: "owner" }, { onConflict: "company_id,user_id" });
    if (error) fail(`Couldn't attach the demo user: ${error.message}`);
    console.log(`✓ ${a["owner-email"]} is the owner of the demo company.${password && !a.password ? ` Password (shown once): ${password}` : ""}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
