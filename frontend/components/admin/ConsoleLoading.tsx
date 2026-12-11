import { ConsoleShell } from "@/components/admin/ConsoleShell";

/** Gold ring on a forest track. Spins only when the visitor allows motion; the label below still says "Loading". */
export function ConsoleSpinner({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-4 text-forest-850">
      <span aria-hidden="true" className="relative block size-14">
        <span className="absolute inset-0 rounded-full border-4 border-forest-850/15" />
        <span className="absolute inset-0 rounded-full border-4 border-transparent border-t-gold-500 border-r-gold-500 motion-safe:animate-spin" />
        <span className="absolute inset-3 rounded-full bg-gold-500/20 motion-safe:animate-pulse" />
      </span>
      <span className="text-sm font-semibold">{label}…</span>
    </div>
  );
}

const block = "rounded-card bg-cream-200/70 motion-safe:animate-pulse";

/**
 * Loading state for live console pages (D-147): the sidebar stays in place with the page highlighted, and only the
 * main area waits. Shows navigation only; the admin check and all data still load inside the page itself.
 */
export function ConsoleLoading({ current, label }: { current: string; label: string }) {
  return (
    <ConsoleShell current={current}>
      <div data-console-loading aria-busy="true" className="relative">
        <div aria-hidden="true" className="grid gap-4">
          <div className={`${block} h-9 w-48`} />
          <div className="grid gap-4 sm:grid-cols-3">
            <div className={`${block} h-24`} />
            <div className={`${block} h-24`} />
            <div className={`${block} h-24`} />
          </div>
          <div className={`${block} h-72`} />
        </div>
        <div className="absolute inset-x-0 top-32 flex justify-center">
          <div className="rounded-card border border-line-card bg-white/90 px-10 py-8 shadow-card">
            <ConsoleSpinner label={label} />
          </div>
        </div>
      </div>
    </ConsoleShell>
  );
}
