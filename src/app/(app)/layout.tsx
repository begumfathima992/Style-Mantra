import { AppShell } from "@/components/app/app-shell";
import { requireProfile } from "@/lib/auth";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const profile = await requireProfile();
  return <AppShell profile={profile}>{children}</AppShell>;
}
