export default function Loading() {
  return <div className="mx-auto w-full max-w-[1440px] animate-pulse space-y-5" role="status" aria-label="Loading instructor page">
    <div className="h-8 w-48 rounded-lg bg-muted" />
    <div className="h-4 w-72 max-w-full rounded bg-muted" />
    <div className="h-40 rounded-2xl bg-muted" />
  </div>;
}
