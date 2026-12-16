import { redirect } from "next/navigation";
import { requireProfile } from "@/lib/auth";
import { isSimpleScanMode } from "@/lib/config";

export default async function Home() {
  const profile = await requireProfile();
  if (profile.role === "owner") redirect("/dashboard");
  redirect(isSimpleScanMode() ? "/scan" : "/pos");
}
