/** One ruled row of key figures. `note` is for a real comparison, such as the change from the previous period. */
export function Figures({ items }: { items: { label: string; value: string; note?: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-8 border-t py-6 lg:grid-cols-4">
      {items.map(({ label, value, note }) => (
        <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="mt-2 text-xl font-semibold tracking-tight sm:text-4xl">{value}</dd>
          {note && <dd className="mt-1 text-sm text-muted-foreground">{note}</dd>}
        </div>
      ))}
    </dl>
  );
}
