import { requireOwner } from "@/lib/auth";
import { ProductsScreen } from "./products-screen";

export const metadata = { title: "Products" };

export default async function ProductsPage() {
  await requireOwner();
  return <ProductsScreen />;
}
