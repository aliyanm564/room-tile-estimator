// npm run user:create -- --email owner@acme.example --company acme-floors [--role owner|staff] [--password …]
// Invite-only: there's no public signup. Without --password a strong one is generated and printed ONCE.
import { admin, args, companyBySlug, fail, findUserByEmail, generatePassword } from "./_shared";

async function main() {
  const a = args({ email: { type: "string" }, company: { type: "string" }, role: { type: "string" }, password: { type: "string" } });
  if (!a.email || !a.company) fail("Usage: npm run user:create -- --email owner@acme.example --company acme-floors [--role owner|staff] [--password …]");
  const role = a.role ?? "owner";
  if (role !== "owner" && role !== "staff") fail('--role must be "owner" or "staff".');
  if (a.password !== undefined && a.password.length < 10) fail("--password must be at least 10 characters.");

  const db = admin();
  const company = await companyBySlug(db, a.company);
  if (!company) fail(`No company with the slug "${a.company}". Create it first: npm run company:create`);

  let user = await findUserByEmail(db, a.email);
  let password: string | null = null;
  if (user) {
    console.log(`• User ${a.email} already exists; attaching to ${company.name}.`);
  } else {
    password = a.password ?? generatePassword();
    const { data, error } = await db.auth.admin.createUser({ email: a.email.trim(), password, email_confirm: true });
    if (error) fail(`Couldn't create the user: ${error.message}`);
    user = data.user;
  }

  const { data: existing } = await db.from("company_members").select("company_id").eq("user_id", user!.id).maybeSingle();
  if (existing && existing.company_id !== company.id) fail(`${a.email} already belongs to another company (one company per user for now).`);
  const { error } = await db.from("company_members").upsert({ company_id: company.id, user_id: user!.id, role }, { onConflict: "company_id,user_id" });
  if (error) fail(`Couldn't attach the user to the company: ${error.message}`);

  console.log(`✓ ${a.email} is ${role === "owner" ? "an owner" : "staff"} of ${company.name}.`);
  if (password && !a.password) console.log(`  Password (shown once; send it securely): ${password}`);
  console.log("  Log in at /login");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
