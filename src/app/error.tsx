"use client";

import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown when the server can't be reached. Staff stay signed in; they just retry. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="font-heading text-2xl">Can&apos;t reach the shop server</h1>
      <p className="max-w-sm text-muted-foreground">
        Check the Wi-Fi or mobile data, then try again. You are still signed in.
      </p>
      <Button className="h-16 min-w-48 text-lg" onClick={() => { reset(); location.reload(); }}>
        <RefreshCw /> Try again
      </Button>
    </main>
  );
}
