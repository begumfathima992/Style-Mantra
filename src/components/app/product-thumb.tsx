import { cn } from "@/lib/utils";
import { swatch } from "@/lib/catalog";

/** Product photo, or a fabric-like placeholder in the first colour's swatch. */
export function ProductThumb({
  src,
  name,
  colour,
  className,
}: {
  src: string | null;
  name: string;
  colour?: string;
  className?: string;
}) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={cn("object-cover", className)} loading="lazy" />;
  }
  const base = swatch(colour ?? "");
  return (
    <div
      aria-hidden
      className={cn("flex items-center justify-center", className)}
      style={{
        backgroundColor: base,
        backgroundImage:
          "repeating-linear-gradient(45deg, rgba(255,255,255,.12) 0 2px, transparent 2px 9px), radial-gradient(circle at 30% 20%, rgba(255,255,255,.25), transparent 60%)",
      }}
    >
      <span className="font-heading text-2xl font-semibold text-white/90 drop-shadow">
        {name.replace(/.*Design\s*/i, "").slice(0, 2) || name.slice(0, 1)}
      </span>
    </div>
  );
}

export function Swatch({ colour, className }: { colour: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-3.5 shrink-0 rounded-full ring-1 ring-black/15", className)}
      style={{ backgroundColor: swatch(colour) }}
    />
  );
}
