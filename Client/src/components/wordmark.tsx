export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-md bg-brand font-heading text-xl font-bold text-accent">
        D
      </span>
      <span className="leading-none">
        <span
          className={`block font-heading text-xl font-bold ${
            light ? "text-white" : "text-ink"
          }`}
        >
          DPrince
        </span>
        <span
          className={`block text-[10px] font-semibold uppercase tracking-[0.18em] ${
            light ? "text-white/70" : "text-zinc-500"
          }`}
        >
          Printing Services
        </span>
      </span>
    </span>
  );
}