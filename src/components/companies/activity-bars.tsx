/** Monthly development counts as thin single-hue bars, with a table view for screen readers. */
export function ActivityBars({ months }: { months: { month: string; n: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.n));
  const label = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  const full = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
  return (
    <figure>
      <div className="flex h-24 items-end gap-1 border-b border-border" aria-hidden>
        {months.map((m) => (
          <div key={m.month} className="group relative flex h-full flex-1 items-end justify-center" title={`${full(m.month)}: ${m.n}`}>
            <div className="w-full max-w-6 rounded-t bg-brand" style={{ height: m.n ? `${Math.max(4, (m.n / max) * 100)}%` : 0 }} />
            <span className="pointer-events-none absolute -top-6 hidden whitespace-nowrap rounded bg-fg px-1.5 py-0.5 text-[11px] text-surface group-hover:block">{full(m.month)}: {m.n}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1 text-[10px] text-muted" aria-hidden>
        {months.map((m) => <span key={m.month} className="flex-1 text-center">{label(m.month)}</span>)}
      </div>
      <table className="sr-only">
        <caption>Developments per month</caption>
        <tbody>{months.map((m) => <tr key={m.month}><th scope="row">{full(m.month)}</th><td>{m.n}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
