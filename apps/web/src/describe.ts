import type { Ball } from '@krikbuzz/shared';

export type BallKind = 'wicket' | 'six' | 'four' | 'extra' | 'dot' | 'runs';

export function ballKind(b: Ball): BallKind {
  if (b.wicket) return 'wicket';
  if (b.runsBat === 6) return 'six';
  if (b.runsBat === 4) return 'four';
  if (b.extrasType) return 'extra';
  return b.totalRuns === 0 ? 'dot' : 'runs';
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The same outcome in words, so nothing depends on colour or shape alone. */
export function outcome(b: Ball): string {
  const parts: string[] = [];
  if (b.wicket) {
    const { type, playerOut, fielder } = b.wicket;
    const how = {
      bowled: 'bowled',
      lbw: 'lbw',
      caught: fielder === b.bowler ? 'caught and bowled' : `caught by ${fielder}`,
      stumped: `stumped by ${fielder}`,
      runout: fielder ? `run out by ${fielder}` : 'run out',
    }[type];
    parts.push(`Wicket! ${playerOut} ${how}`);
  }
  if (b.extrasType === 'wide') parts.push(b.extrasRuns > 1 ? `wide, ${plural(b.extrasRuns, 'run')} in all` : 'wide');
  if (b.extrasType === 'noball') parts.push('no-ball');
  if (b.extrasType === 'bye') parts.push(plural(b.extrasRuns, 'bye'));
  if (b.extrasType === 'legbye') parts.push(plural(b.extrasRuns, 'leg bye'));
  if (b.runsBat === 6) parts.push('six');
  else if (b.runsBat === 4) parts.push('four');
  else if (b.runsBat > 0) parts.push(plural(b.runsBat, 'run'));
  if (parts.length === 0) parts.push('no run');
  const text = parts.join(', ');
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Short mark inside the ball badge. */
export function mark(b: Ball): string {
  if (b.wicket) return 'W';
  if (b.extrasType === 'wide') return b.extrasRuns > 1 ? `${b.extrasRuns}wd` : 'wd';
  if (b.extrasType === 'noball') return b.runsBat > 0 ? `${b.runsBat}nb` : 'nb';
  if (b.extrasType === 'bye') return `${b.extrasRuns}b`;
  if (b.extrasType === 'legbye') return `${b.extrasRuns}lb`;
  return String(b.totalRuns);
}

export interface OverGroup {
  key: string;
  over: number;
  innings: number;
  runNo: number;
  team: string;
  runs: number;
  /** Newest first. */
  balls: Ball[];
}

/** Groups balls (oldest first) into overs, newest first. */
export function groupByOver(balls: Ball[]): OverGroup[] {
  const groups: OverGroup[] = [];
  for (const b of balls) {
    const key = `${b.runNo}-${b.innings}-${b.over}`;
    let group = groups[0];
    if (group?.key !== key) {
      group = { key, over: b.over, innings: b.innings, runNo: b.runNo, team: b.score.battingTeam, runs: 0, balls: [] };
      groups.unshift(group);
    }
    group.balls.unshift(b);
    group.runs += b.totalRuns;
  }
  return groups;
}

/** All balls of the over are here, from its first to its last. */
export function isFinishedOver(group: OverGroup): boolean {
  const newest = group.balls[0]!;
  const begun = group.balls.at(-1)!.score.thisOver.length === 1;
  return begun && ((newest.legal && newest.ballInOver === 6) || newest.score.inningsEnded);
}

/** One sentence about a finished over, made from its balls. No AI is involved. */
export function overRecap(group: OverGroup): string {
  const { balls } = group;
  const { score } = balls[0]!;
  const count = (test: (b: Ball) => boolean) => balls.filter(test).length;
  const parts = [plural(group.runs, 'run')];
  const fours = count((b) => b.runsBat === 4);
  const sixes = count((b) => b.runsBat === 6);
  if (fours > 0) parts.push(plural(fours, 'four'));
  if (sixes > 0) parts.push(sixes === 1 ? '1 six' : `${sixes} sixes`);
  const out = balls.filter((b) => b.wicket).map((b) => b.wicket!.playerOut).reverse();
  if (out.length > 0) parts.push(`${plural(out.length, 'wicket')} (${out.join(', ')})`);
  const bowler = score.bowler ? ` ${score.bowler.name} has ${score.bowler.wickets}/${score.bowler.runs}.` : '';
  return `${parts.join(', ')}.${bowler}`;
}

export const FILTERS = [
  { id: 'over', label: 'By over' },
  { id: 'boundaries', label: 'Boundaries' },
  { id: 'wickets', label: 'Wickets' },
  { id: 'ai', label: 'AI lines' },
] as const;
export type Filter = (typeof FILTERS)[number]['id'];

export function matchesFilter(b: Ball, filter: Filter): boolean {
  if (filter === 'boundaries') return b.runsBat === 4 || b.runsBat === 6;
  if (filter === 'wickets') return b.wicket !== null;
  if (filter === 'ai') return b.commentarySource === 'ai';
  return true;
}
