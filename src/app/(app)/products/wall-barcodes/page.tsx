import { requireOwner } from "@/lib/auth";
import { WallBarcodesScreen } from "./wall-barcodes-screen";

export const metadata = { title: "Wall barcodes" };

export default async function WallBarcodesPage() {
  await requireOwner();
  return <WallBarcodesScreen />;
}
