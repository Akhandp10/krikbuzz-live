/** Pill switch. The marked pill slides to its new place. */
export function Tabs<T extends string>(props: {
  label: string;
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const index = props.tabs.findIndex((t) => t.id === props.value);
  return (
    <div role="group" aria-label={props.label} className="relative flex rounded-full border border-line bg-card p-1">
      <span
        aria-hidden="true"
        className="absolute inset-y-1 left-1 rounded-full bg-raised transition-transform duration-200 ease-out"
        style={{ width: `calc((100% - 0.5rem) / ${props.tabs.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {props.tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === props.value}
          onClick={() => props.onChange(t.id)}
          className="relative min-h-11 min-w-0 flex-1 cursor-pointer rounded-full text-[0.84rem] font-semibold text-muted transition-colors aria-pressed:text-ink aria-pressed:underline aria-pressed:decoration-marigold aria-pressed:decoration-2 aria-pressed:underline-offset-[6px] sm:text-base"
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
