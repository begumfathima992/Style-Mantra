import { requireOwner } from "@/lib/auth";
import { HangerLabelsScreen } from "./hanger-labels-screen";

export const metadata = { title: "Hanger labels" };

export default async function HangerLabelsPage() {
  await requireOwner();
  return <HangerLabelsScreen />;
}
