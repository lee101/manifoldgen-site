import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Page Not Found',
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <main className="grid min-h-[75vh] place-items-center bg-[var(--color-ink)] px-5 py-20 text-white">
      <div className="mx-auto max-w-xl text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--color-accent-2)]">404 · Not found</p>
        <h1 className="mt-4 font-display text-4xl font-700 tracking-tight sm:text-5xl">That frame doesn’t exist.</h1>
        <p className="mt-4 text-base leading-7 text-white/65">
          The page you asked for moved or was never generated. Jump back into Studio, browse all creative tools, or explore available models.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link href="/" className="inline-flex min-h-[44px] items-center rounded-full bg-[var(--color-accent-solid)] px-5 text-sm font-semibold text-white transition hover:brightness-110">
            Go home
          </Link>
          <Link href="/studio" className="inline-flex min-h-[44px] items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white/85 transition hover:border-white/40 hover:text-white">
            Open Studio
          </Link>
          <Link href="/tools" className="inline-flex min-h-[44px] items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white/85 transition hover:border-white/40 hover:text-white">
            Browse Tools
          </Link>
          <Link href="/models" className="inline-flex min-h-[44px] items-center rounded-full border border-white/20 px-5 text-sm font-semibold text-white/85 transition hover:border-white/40 hover:text-white">
            Models
          </Link>
        </div>
      </div>
    </main>
  );
}
