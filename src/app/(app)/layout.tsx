import { AppShell } from "@/components/app/app-shell";
import { requireProfile } from "@/lib/auth";
import { isSimpleScanMode } from "@/lib/config";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const profile = await requireProfile();
  return <AppShell profile={profile} simpleScan={isSimpleScanMode()}>{children}</AppShell>;
}
