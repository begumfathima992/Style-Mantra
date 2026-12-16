import { Suspense } from "react";
import { requireOwner } from "@/lib/auth";
import { LabelsScreen } from "./labels-screen";

export const metadata = { title: "Print labels" };

export default async function LabelsPage() {
  await requireOwner();
  return (
    <Suspense>
      <LabelsScreen />
    </Suspense>
  );
}
