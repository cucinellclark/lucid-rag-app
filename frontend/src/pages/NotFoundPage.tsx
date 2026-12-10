import { Link, useLocation } from 'react-router-dom'

/** Any address the app has no page for. */
export default function NotFoundPage() {
  const { pathname } = useLocation()
  return (
    <main className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="text-sm font-medium text-muted-foreground">404</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-3 text-sm text-muted-foreground">
        Nothing lives at <code className="rounded bg-muted px-1 py-0.5 text-xs">{pathname}</code>. It may have
        moved, or the link may be mistyped.
      </p>
      <div className="mt-6 flex justify-center gap-3 text-sm">
        <Link to="/" className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground hover:bg-primary/90">
          Home
        </Link>
        <Link to="/hypotheses" className="rounded-md border px-3 py-1.5 hover:bg-muted">
          Hypotheses
        </Link>
        <Link to="/experiments" className="rounded-md border px-3 py-1.5 hover:bg-muted">
          Experiments
        </Link>
      </div>
    </main>
  )
}
