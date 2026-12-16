import type { Viewport } from "next";
import { ProfileProvider } from "@/components/app/profile-context";
import { requireProfile } from "@/lib/auth";

export const metadata = { title: "Scan" };
export const viewport: Viewport = { themeColor: "#0c0a09" };

/** Full-screen, no navigation chrome: the scan screen is the whole app for staff. */
export default async function ScanLayout({ children }: LayoutProps<"/scan">) {
  const profile = await requireProfile();
  return <ProfileProvider profile={profile}>{children}</ProfileProvider>;
}
