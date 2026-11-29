import type { Metadata } from "next";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Company login" };

// Invite-only: accounts are created by the platform admins (npm run user:create). No signup.
export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col justify-center gap-6 px-4 py-10">
      <div>
        <h1 className="text-2xl font-bold">Company login</h1>
        <p className="mt-1 text-sm text-stone-600">For flooring companies. Accounts are set up by invitation.</p>
      </div>
      <LoginForm />
    </main>
  );
}
