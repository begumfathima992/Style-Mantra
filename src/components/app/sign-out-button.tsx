"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSupabase } from "@/lib/supabase/client";

export function SignOutButton({
  variant = "ghost",
  className,
  compact,
}: {
  variant?: "ghost" | "outline";
  className?: string;
  compact?: boolean;
}) {
  const router = useRouter();
  return (
    <Button
      variant={variant}
      className={className}
      size={compact ? "icon" : "default"}
      aria-label="Sign out"
      onClick={async () => {
        await getSupabase().auth.signOut();
        router.replace("/login");
        router.refresh();
      }}
    >
      <LogOut />
      {!compact && "Sign out"}
    </Button>
  );
}
