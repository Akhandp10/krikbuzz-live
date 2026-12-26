import { winChance, type Score } from '@krikbuzz/shared';

/** Two shares of one bar, with both numbers in words, so the lengths are never the only information. */
export function WinBar({ score, oversPerInnings }: { score: Score; oversPerInnings: number }) {
  const batting = winChance(score, oversPerInnings);
  return (
    <div data-testid="win-chance">
      <h2 className="text-sm text-muted" title="A simple formula from the score, wickets and balls left. Not AI.">
        Win chance (estimate)
      </h2>
      <p className="mt-0.5 flex items-baseline justify-between gap-3 font-score text-[1.625rem] leading-tight low:text-2xl low:leading-none font-semibold">
        <span>
          {score.battingTeam} {batting}%
        </span>
        <span className="text-muted">
          {100 - batting}% {score.bowlingTeam}
        </span>
      </p>
      <div aria-hidden="true" className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
        <div className="bg-marigold transition-[flex-basis] duration-500 ease-out" style={{ flexBasis: `${batting}%` }} />
        <div className="flex-1 bg-slate" />
      </div>
    </div>
  );
}
