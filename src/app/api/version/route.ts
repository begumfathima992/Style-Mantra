/** Public build info, to check which commit a deployment is running. No data, no secrets. */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    {
      app: "eastern-thread",
      commit: process.env.RENDER_GIT_COMMIT ?? process.env.VERCEL_GIT_COMMIT_SHA ?? null,
      simpleScanMode: process.env.SIMPLE_SCAN_MODE?.trim().toLowerCase() === "true",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
