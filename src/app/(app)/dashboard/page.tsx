import { requireOwner } from "@/lib/auth";
import { DashboardScreen } from "./dashboard-screen";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  await requireOwner();
  return <DashboardScreen />;
}
