import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={cn("size-9 shrink-0", className)}>
      <rect width="64" height="64" rx="14" fill="#6b1d2a" />
      <circle cx="32" cy="32" r="20" fill="none" stroke="#d9b45a" strokeWidth="2.5" strokeDasharray="4 3" />
      <path d="M24 22h16M32 22v20M24 42h16" stroke="#fbf3e4" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export function Brand({ className, light }: { className?: string; light?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <div className="leading-none">
        <div className={cn("font-heading text-lg font-semibold tracking-tight", light && "text-sidebar-accent-foreground")}>
          Eastern Thread
        </div>
        <div className={cn("mt-0.5 text-[10px] uppercase tracking-[0.2em]", light ? "text-gold" : "text-muted-foreground")}>
          Embroidered wear
        </div>
      </div>
    </div>
  );
}
