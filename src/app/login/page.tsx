import { Suspense } from "react";
import { Brand } from "@/components/app/brand";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="relative flex flex-1 items-center justify-center overflow-hidden p-6">
      <div
        aria-hidden
        className="absolute inset-0 -z-10 opacity-60"
        style={{
          background:
            "radial-gradient(60rem 40rem at 10% -10%, oklch(0.94 0.04 80), transparent), radial-gradient(50rem 30rem at 110% 110%, oklch(0.93 0.04 18), transparent)",
        }}
      />
      <div className="w-full max-w-sm">
        <Brand className="mb-8 justify-center" />
        <div className="rounded-2xl border bg-card p-6 shadow-sm">
          <h1 className="font-heading text-2xl font-semibold">Staff sign in</h1>
          <p className="mt-1 text-sm text-muted-foreground">Use the account the shop owner set up for you.</p>
          <div className="stitch my-5 opacity-60" />
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
