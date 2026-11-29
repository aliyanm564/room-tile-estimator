// npm run admin:grant -- --email you@consulting.example   (the user must already exist)
import { admin, args, fail, findUserByEmail } from "./_shared";

async function main() {
  const a = args({ email: { type: "string" } });
  if (!a.email) fail("Usage: npm run admin:grant -- --email you@consulting.example");
  const db = admin();
  const user = await findUserByEmail(db, a.email);
  if (!user) fail(`No user with the email ${a.email}. Create the account first (Supabase dashboard → Authentication → Add user, or npm run user:create).`);
  const { error } = await db.from("platform_admins").upsert({ user_id: user.id }, { onConflict: "user_id" });
  if (error) fail(`Couldn't grant platform admin: ${error.message}`);
  console.log(`✓ ${a.email} is a platform admin (read access to every company).`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
