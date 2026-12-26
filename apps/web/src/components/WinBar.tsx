import { winChance, type Score } from '@krikbuzz/shared';

/** Two shares of one bar, with both numbers in words, so the lengths are never the only information. */
export function WinBar({ score, oversPerInnings }: { score: Score; oversPerInnings: number }) {
  const batting = winChance(score, oversPerInnings);
  const sides = [
    { team: score.battingTeam, chance: batting },
    { team: score.bowlingTeam, chance: 100 - batting },
  ];
  return (
    <div data-testid="win-chance">
      <p className="flex items-baseline justify-between gap-3 text-sm">
        <span>
          <strong>{sides[0]!.team}</strong> {sides[0]!.chance}%
        </span>
        <span className="text-muted" title="A simple formula from the score, wickets and balls left. Not AI.">
          Win chance · Estimate
        </span>
        <span>
          {sides[1]!.chance}% <strong>{sides[1]!.team}</strong>
        </span>
      </p>
      <div aria-hidden="true" className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
        <div className="rounded-l-full bg-ink transition-[flex-basis] duration-500 ease-out" style={{ flexBasis: `${batting}%` }} />
        <div className="flex-1 rounded-r-full bg-line" />
      </div>
    </div>
  );
}
