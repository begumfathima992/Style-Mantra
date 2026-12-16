import { requireOwner } from "@/lib/auth";
import { ProductEditor } from "./product-editor";

export const metadata = { title: "Edit product" };

export default async function ProductEditPage({ params }: PageProps<"/products/[id]">) {
  await requireOwner();
  const { id } = await params;
  return <ProductEditor id={id === "new" ? null : id} />;
}
