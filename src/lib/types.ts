export type Role = "owner" | "staff";
export type Size = "S" | "M" | "L" | "XL" | "XXL";
export type PaymentMethod = "cash" | "card" | "split";
export type SaleStatus = "completed" | "refunded" | "partially_refunded";
export type MovementType = "received" | "sold" | "returned" | "adjusted";

export type Profile = { id: string; name: string; role: Role };

export type Category = { id: string; name: string };

export type Variant = {
  id: string;
  product_id: string;
  colour: string;
  size: Size;
  sku: string;
  barcode: string;
  stock: number;
  low_stock_threshold: number;
  image_url: string | null;
};

export type Product = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category_id: string | null;
  price_pence: number;
  image_url: string | null;
  active: boolean;
  created_at: string;
  variants: Variant[];
};

export type ReceiptItem = {
  id: string;
  variant_id: string;
  product_name: string;
  colour: string;
  size: Size;
  sku: string;
  qty: number;
  unit_price_pence: number;
  line_total_pence: number;
  returned_qty: number;
};

export type Receipt = {
  id: string;
  receipt_no: string;
  created_at: string;
  staff_name: string;
  subtotal_pence: number;
  discount_pence: number;
  total_pence: number;
  payment_method: PaymentMethod;
  cash_pence: number;
  card_pence: number;
  cash_tendered_pence: number | null;
  change_pence: number;
  refunded_pence: number;
  customer_name: string | null;
  customer_phone: string | null;
  status: SaleStatus;
  items: ReceiptItem[];
  returns: {
    id: string;
    refund_pence: number;
    refund_method: "cash" | "card";
    reason: string | null;
    created_at: string;
    staff_name: string;
  }[];
};

export type Movement = {
  id: string;
  type: MovementType;
  qty_change: number;
  stock_after: number;
  reason: string | null;
  created_at: string;
  staff: { name: string } | null;
  sale: { receipt_no: string } | null;
};
