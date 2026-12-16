export const metadata = { title: "Offline" };

export default function Offline() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <h1 className="font-heading text-3xl">You&apos;re offline</h1>
      <p className="max-w-sm text-muted-foreground">
        The till needs a connection to check stock and record sales. Reconnect to the shop Wi-Fi and this page will
        reload.
      </p>
      <script
        dangerouslySetInnerHTML={{ __html: "addEventListener('online',()=>location.replace('/'))" }}
      />
    </main>
  );
}
