/** Plain tabs. The chosen one has a line under it as well as a brighter colour. */
export function Tabs<T extends string>(props: {
  label: string;
  tabs: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="flex border-b border-line max-lg:justify-between max-lg:px-1 lg:gap-7 lg:px-6 slim:px-4">
      {props.tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === props.value}
          onClick={() => props.onChange(t.id)}
          className="-mb-px min-h-[3.25rem] low:min-h-10.5 cursor-pointer border-b-3 border-transparent px-2 font-semibold text-muted transition-colors hover:text-ink aria-pressed:border-marigold aria-pressed:text-ink lg:px-0"
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
