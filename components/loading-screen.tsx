export function LoadingScreen({
  title = "Loading workspace",
  description = "Warming up your retrieval dashboard."
}: {
  title?: string;
  description?: string;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="panel flex w-full max-w-md items-center gap-4 p-6">
        <div className="h-10 w-10 animate-pulse rounded-2xl bg-sky-400/20" />
        <div className="space-y-2">
          <div className="text-sm font-medium text-zinc-100">{title}</div>
          <div className="text-sm text-zinc-500">{description}</div>
        </div>
      </div>
    </main>
  );
}
