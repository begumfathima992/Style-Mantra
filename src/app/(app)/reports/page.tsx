import { requireOwner } from "@/lib/auth";
import { ReportsScreen } from "./reports-screen";

export const metadata = { title: "Reports" };

export default async function ReportsPage() {
  await requireOwner();
  return <ReportsScreen />;
}
