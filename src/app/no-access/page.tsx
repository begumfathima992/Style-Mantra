import { Brand } from "@/components/app/brand";
import { SignOutButton } from "@/components/app/sign-out-button";

export const metadata = { title: "No access" };

export default function NoAccess() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <Brand />
      <h1 className="font-heading text-2xl">This account isn&apos;t set up for the shop</h1>
      <p className="max-w-sm text-muted-foreground">Ask the owner to add you as staff, then sign in again.</p>
      <SignOutButton variant="outline" />
    </main>
  );
}
