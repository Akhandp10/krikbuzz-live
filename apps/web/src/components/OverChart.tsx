import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { OverGroup } from '../describe.js';

/** Fewer overs than this do not get wider bars. */
const MIN_COLUMNS = 11;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const wicketsIn = (g: OverGroup) => g.balls.filter((b) => b.wicket).length;

/** Runs per over. One tab stop: the arrow keys go from over to over. */
export function OverChart(props: { overs: OverGroup[]; shown: OverGroup | null; onPick: (over: number) => void }) {
  const { overs, shown, onPick } = props;
  const most = Math.max(1, ...overs.map((g) => g.runs));
  // By number, not by count: older overs load a moment later, and no bar may move away from a finger then.
  const columns = Math.max(MIN_COLUMNS, overs.at(-1)?.over ?? 0);
  const bars = useRef<HTMLDivElement>(null);

  // On a narrow screen the chart scrolls sideways. Keep the shown over in sight, without moving the page.
  useEffect(() => {
    const box = bars.current;
    const bar = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && bar) box.scrollLeft = bar.offsetLeft - box.clientWidth / 2;
  }, [shown?.key]);

  const onKeyDown = (e: KeyboardEvent) => {
    const at = overs.findIndex((g) => g.key === shown?.key);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: overs.length - 1 }[e.key];
    const next = to === undefined ? undefined : overs[to];
    if (!next) return;
    e.preventDefault();
    onPick(next.over);
    bars.current?.querySelector<HTMLElement>(`[data-over="${next.over}"]`)?.focus();
  };

  return (
    <div
      ref={bars}
      role="toolbar"
      aria-label="Runs per over. Choose an over to see its balls"
      data-testid="over-chart"
      onKeyDown={onKeyDown}
      className="relative grid overflow-x-auto [--bars:77px] [--column:1.5rem] slim:[--column:1rem] low:[--bars:29px] [scrollbar-width:none]"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(var(--column), 1fr))` }}
    >
      {overs.map((g) => {
        const out = wicketsIn(g);
        const on = g.key === shown?.key;
        return (
          <button
            key={g.key}
            type="button"
            data-over={g.over}
            aria-pressed={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onPick(g.over)}
            style={{ gridColumn: g.over, gridRow: 1 }}
            className="group flex h-[calc(var(--bars)+4.1rem)] cursor-pointer flex-col items-center justify-end px-[clamp(1px,0.5cqi,3px)] text-[0.8125rem] leading-none font-semibold text-muted aria-pressed:text-picked focus-visible:-outline-offset-2"
          >
            <span className="sr-only">
              Over {g.over}: {plural(g.runs, 'run')}
              {out > 0 && `, ${plural(out, 'wicket')}`}
            </span>
            {out > 0 && (
              <span aria-hidden="true" className="mb-1.5 grid h-[1.125rem] min-w-[1.125rem] place-items-center rounded-[4px] bg-wicket px-0.5 text-xs text-white">
                {out > 1 && out}W
              </span>
            )}
            <span aria-hidden="true" className={`mb-1.5 ${on ? '' : 'text-ink/85'}`}>{g.runs}</span>
            <span
              className={`w-full shrink-0 rounded-t-[3px] ${on ? 'bg-marigold' : 'bg-bar group-hover:bg-bar-hover'}`}
              style={{ height: `max(2px, calc(var(--bars) * ${g.runs / most}))` }}
            />
            <span aria-hidden="true" className="mt-1.5 pb-0.5">{g.over}</span>
          </button>
        );
      })}
    </div>
  );
}
