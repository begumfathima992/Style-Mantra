import { redirect } from "next/navigation";
import { isSimpleScanMode } from "@/lib/config";
import { PosScreen } from "./pos-screen";

export const metadata = { title: "Sell" };

export default function PosPage() {
  // The full cart / payment till stays in the code; SIMPLE_SCAN_MODE hides it.
  if (isSimpleScanMode()) redirect("/scan");
  return <PosScreen />;
}
