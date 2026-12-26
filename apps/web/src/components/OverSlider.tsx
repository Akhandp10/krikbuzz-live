import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { OverGroup } from '../describe.js';
import type { BallView } from '../view.js';

const SLIDE_MS = 200;
/** A finger has to move this far sideways, and more sideways than down, before it is a swipe. */
const SWIPE_STARTS_PX = 10;
/** The share of the width after which letting go changes the over. */
const SWIPE_SHARE = 0.2;
/** Below the small scoreboard and the title row, which stay at the top on a phone. */
const STICKY_PX = 104;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const order = (g: OverGroup) => g.innings * 1000 + g.over;

function titleOf(g: OverGroup) {
  const { bowler, score } = g.balls[0]!;
  return { over: `Over ${g.over}`, bowler, runs: plural(g.runs, 'run'), score: `${score.runs}/${score.wickets}` };
}

function Step(props: { label: string; path: string; to: OverGroup | undefined; onPick: (over: number) => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      disabled={!props.to}
      onClick={() => props.to && props.onPick(props.to.over)}
      className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-raised disabled:cursor-default disabled:bg-transparent disabled:opacity-35 desk:size-8"
    >
      <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3.5">
        <path d={props.path} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** One over at a time. Newer overs are to the right, as in the chart. */
export function OverSlider(props: {
  overs: OverGroup[];
  view: BallView;
  children: (over: OverGroup) => ReactNode;
}) {
  const { overs, view } = props;
  const shown = view.shown!;
  const at = overs.findIndex((g) => g.key === shown.key);
  const older = overs[at - 1];
  const newer = at < 0 ? undefined : overs[at + 1];
  const title = titleOf(shown);

  /** How far the finger has pulled the over, and whether it is still down. */
  const [drag, setDrag] = useState({ dx: 0, down: false });
  /** What the last change was: which over leaves, to which side, and from where. */
  const [slide, setSlide] = useState({ from: shown, to: shown.key, towards: 0, dragged: 0 });
  const [spoken, setSpoken] = useState('');
  if (slide.to !== shown.key) {
    const sameInnings = slide.from.runNo === shown.runNo && slide.from.innings === shown.innings;
    setSlide({ from: slide.from, to: shown.key, towards: sameInnings ? Math.sign(order(shown) - order(slide.from)) : 0, dragged: drag.dx });
    setDrag({ dx: 0, down: false });
    setSpoken(Object.values(title).join(', '));
  }
  const leaving = slide.from.key !== shown.key && slide.towards !== 0 ? overs.find((g) => g.key === slide.from.key) : undefined;
  useEffect(() => {
    // A timer and not the end of the animation: with reduced motion there is no animation.
    const timer = setTimeout(() => setSlide((s) => (s.from.key === shown.key ? s : { ...s, from: shown })), SLIDE_MS);
    return () => clearTimeout(timer);
    // `shown` is a new object with every ball. Only another over starts a slide.
  }, [shown.key]);

  const pane = useRef<HTMLDivElement>(null);
  /** The arrow keys were used on the balls, so the next over has to get the focus. */
  const refocus = useRef(false);
  /** The newest ball as last drawn, and how far down it was. */
  const newest = useRef({ key: shown.key, seq: 0, top: 0 });
  useLayoutEffect(() => {
    const el = pane.current!;
    const topOf = (seq: number) => el.querySelector<HTMLElement>(`[data-seq="${seq}"]`)?.offsetTop ?? 0;
    const before = newest.current;
    const { seq } = shown.balls[0]!;
    newest.current = { key: shown.key, seq, top: topOf(seq) };
    const above = STICKY_PX - el.getBoundingClientRect().top;
    if (before.key !== shown.key) {
      // Start at the newest ball of the new over, and keep the keyboard where it was.
      el.scrollTop = 0;
      if (above > 0) window.scrollBy(0, -above);
      const focused = document.activeElement;
      const wasHere = focused instanceof HTMLElement && focused.dataset.over === before.key;
      if (refocus.current || wasHere) el.focus({ preventScroll: true });
      refocus.current = false;
    } else if (seq !== before.seq) {
      // New balls go in at the top. Move along with them if the reader is further down.
      const grown = topOf(before.seq) - before.top;
      if (el.scrollTop > 0) el.scrollTop += grown;
      else if (above > 0) window.scrollBy(0, grown);
    }
  });

  const { setReading } = view;
  useEffect(() => {
    const check = () => {
      const el = pane.current;
      if (el) setReading(el.scrollTop > 4 || el.getBoundingClientRect().top < STICKY_PX - 8);
    };
    window.addEventListener('scroll', check, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', check, { capture: true });
  });

  const finger = useRef<{ id: number; x: number; y: number; swiping: boolean } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' && e.isPrimary) finger.current = { id: e.pointerId, x: e.clientX, y: e.clientY, swiping: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const start = finger.current;
    if (start?.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    if (!start.swiping) {
      if (Math.abs(dx) < SWIPE_STARTS_PX || Math.abs(dx) < Math.abs(e.clientY - start.y)) return;
      start.swiping = true;
    }
    // Nothing that way: give a little, so it feels like an end and not like a fault.
    setDrag({ dx: (dx > 0 ? older : newer) ? dx : dx / 5, down: true });
  };
  const onPointerEnd = (e: PointerEvent) => {
    const start = finger.current;
    if (start?.id !== e.pointerId) return;
    finger.current = null;
    if (!start.swiping) return;
    const dx = e.clientX - start.x;
    const to = dx > 0 ? older : newer;
    if (e.type === 'pointerup' && to && Math.abs(dx) > pane.current!.clientWidth * SWIPE_SHARE) view.pickOver(to.over);
    else setDrag({ dx: 0, down: false });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const to = e.key === 'ArrowLeft' ? older : e.key === 'ArrowRight' ? newer : undefined;
    if (!to) return;
    e.preventDefault();
    refocus.current = e.target === pane.current;
    view.pickOver(to.over);
  };

  // While the finger is down, the over it pulls in is there as well.
  const beside = drag.dx > 0 ? older : drag.dx < 0 ? newer : undefined;
  const panes: { over: OverGroup; className: string; style?: CSSProperties }[] = [
    {
      over: shown,
      className: `relative ${leaving ? 'animate-slide-in' : drag.down ? '' : 'transition-transform duration-200'}`,
      style: drag.dx === 0 ? {} : { transform: `translateX(${drag.dx}px)` },
    },
  ];
  if (leaving) panes.push({ over: leaving, className: 'absolute inset-x-0 top-0 animate-slide-out motion-reduce:hidden' });
  if (beside && beside !== leaving) {
    panes.push({ over: beside, className: 'absolute inset-x-0 top-0', style: { transform: `translateX(calc(${drag.dx > 0 ? '-' : ''}100% + ${drag.dx}px))` } });
  }
  panes.sort((a, b) => order(a.over) - order(b.over));

  return (
    <div role="group" aria-label="Overs" onKeyDown={onKeyDown} className="flex min-h-0 flex-1 flex-col border-t border-line">
      <div className="z-10 -mx-2 flex items-center gap-1 bg-card py-0.5 max-lg:sticky max-lg:top-13 desk:py-1.5 low:py-0.5">
        <Step label="Previous over" path="M8 1.5 3.5 6 8 10.5" to={older} onPick={view.pickOver} />
        <h3 className="flex min-w-0 flex-1 justify-center gap-[0.4em] text-[0.9375rem] font-normal whitespace-nowrap text-muted" data-testid="over-title">
          <strong className="font-semibold text-ink">{title.over}</strong>
          <span aria-hidden="true">·</span>
          <span className="truncate">{title.bowler}</span>
          {/* The chart shows the runs too, and the button needs the room. */}
          <span className={`contents ${view.atLive ? '' : 'slim:hidden'}`}>
            <span aria-hidden="true">·</span>
            <span>{title.runs}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>{title.score}</span>
        </h3>
        {!view.atLive && <BackToLive onClick={view.backToLive} />}
        <Step label="Next over" path="M4 1.5 8.5 6 4 10.5" to={newer} onPick={view.pickOver} />
      </div>
      {/* Says the title when another over is shown, not again with each of its balls. */}
      <p role="status" className="sr-only" data-testid="over-spoken">
        {spoken}
      </p>
      <div
        data-testid="over-slider"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        // Sideways is ours, up and down stays with the browser.
        className="relative -mx-5 touch-pan-y slim:-mx-4 overflow-x-clip [overflow-anchor:none] desk:min-h-0 desk:flex-1 desk:overflow-hidden desk:[container-type:size]"
      >
        {panes.map(({ over, className, style }) => {
          const current = over === shown;
          return (
            <div
              key={over.key}
              ref={current ? pane : undefined}
              data-over={over.key}
              data-current={current || undefined}
              // Focusable for the arrow keys: left and right change the over, up and down scroll.
              tabIndex={current ? 0 : -1}
              role="region"
              aria-label={`Balls of over ${over.over}`}
              aria-hidden={!current}
              inert={!current}
              className={`touch-pan-y px-5 pb-2 slim:px-4 low:pb-1 [overflow-anchor:none] [scrollbar-width:thin] focus-visible:-outline-offset-3 desk:h-full desk:overflow-y-auto ${className}`}
              style={{ '--towards': slide.towards, '--dragged': `${slide.dragged}px`, ...style } as CSSProperties}
            >
              {props.children(over)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** On a phone it floats, because the title row has no room for it. */
export const BackToLive = ({ onClick }: { onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    className="shrink-0 cursor-pointer rounded-md bg-marigold px-2.5 text-sm font-semibold text-marigold-ink max-lg:fixed max-lg:bottom-5 max-lg:left-1/2 max-lg:z-20 max-lg:min-h-11 max-lg:-translate-x-1/2 max-lg:px-5 max-lg:shadow-lg max-lg:shadow-black/30 lg:min-h-7"
  >
    Back to live
  </button>
);
