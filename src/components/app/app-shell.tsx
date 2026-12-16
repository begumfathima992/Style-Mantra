"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Barcode,
  Boxes,
  FileSpreadsheet,
  PackagePlus,
  ScanBarcode,
  ScanLine,
  Shirt,
  Tag,
  Undo2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { Profile } from "@/lib/types";
import { Brand, BrandMark } from "./brand";
import { ProfileProvider } from "./profile-context";
import { SignOutButton } from "./sign-out-button";

const NAV = [
  { href: "/pos", label: "Sell", icon: ScanBarcode, owner: false },
  { href: "/returns", label: "Returns", icon: Undo2, owner: false },
  { href: "/stock-in", label: "Stock in", icon: PackagePlus, owner: false },
  { href: "/inventory", label: "Inventory", icon: Boxes, owner: false },
  { href: "/dashboard", label: "Dashboard", icon: BarChart3, owner: true },
  { href: "/products", label: "Products", icon: Shirt, owner: true },
  { href: "/products/hanger-labels", label: "Hanger labels", icon: Tag, owner: true },
  { href: "/products/wall-barcodes", label: "Wall barcodes", icon: Barcode, owner: true },
  { href: "/reports", label: "Reports", icon: FileSpreadsheet, owner: true },
];

export function AppShell({
  profile,
  simpleScan = false,
  children,
}: {
  profile: Profile;
  simpleScan?: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const items = NAV.filter((n) => !n.owner || profile.role === "owner").map((n) =>
    simpleScan && n.href === "/pos" ? { ...n, href: "/scan", label: "Scan", icon: ScanLine } : n,
  );
  // Highlight only the most specific match (/products/hanger-labels, not also /products).
  const matches = items.filter((n) => pathname === n.href || pathname.startsWith(`${n.href}/`));
  const current = matches.sort((a, b) => b.href.length - a.href.length)[0]?.href;
  const active = (href: string) => href === current;

  return (
    <ProfileProvider profile={profile}>
      <div className="flex min-h-dvh">
        {/* Sidebar: tablets and up */}
        <aside className="no-print sticky top-0 hidden h-dvh w-60 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex lg:w-64">
          <Brand light className="px-5 pt-6 pb-5" />
          <div className="stitch mx-5 mb-4 opacity-50" />
          <nav className="flex-1 space-y-1 px-3">
            {items.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex h-12 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition-colors",
                  active(href)
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-5" />
                {label}
              </Link>
            ))}
          </nav>
          <div className="m-3 flex items-center gap-3 rounded-xl bg-sidebar-accent/60 p-3">
            <div className="flex size-9 items-center justify-center rounded-full bg-gold font-semibold text-sidebar-primary-foreground">
              {profile.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-medium text-sidebar-accent-foreground">{profile.name}</div>
              <div className="text-xs capitalize text-sidebar-foreground/60">{profile.role}</div>
            </div>
            <SignOutButton compact className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-white" />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Phone header */}
          <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur md:hidden">
            <div className="flex items-center gap-2">
              <BrandMark className="size-8" />
              <span className="font-heading text-lg font-semibold">Eastern Thread</span>
            </div>
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              {profile.name.split(" ")[0]}
              <SignOutButton compact />
            </div>
          </header>

          <main className="flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">{children}</main>

          {/* Phone tab bar */}
          <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
            {items.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex h-16 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium",
                  active(href) ? "text-primary" : "text-muted-foreground",
                )}
              >
                <Icon className="size-5" />
                <span className="truncate">{label}</span>
              </Link>
            ))}
          </nav>
        </div>
      </div>
    </ProfileProvider>
  );
}
