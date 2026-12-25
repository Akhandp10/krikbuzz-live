import type { Ball } from '@krikbuzz/shared';
import { isPlainLine, numbersIn, onlyTheseNames, wordCount } from './text-check.js';

const MAX_WORDS = 25;

/** Everything a commentary line may be based on. This is all the LLM gets to see. */
export function commentaryFacts(b: Ball) {
  return {
    bowler: b.bowler,
    batter: b.batter,
    result: resultInWords(b),
    ...(b.wicket ? { playerOut: b.wicket.playerOut, fielder: b.wicket.fielder } : {}),
    ...(b.freeHit ? { freeHit: true } : {}),
  };
}

function resultInWords(b: Ball): string {
  const runs = (n: number) => (n === 0 ? 'no run' : n === 1 ? '1 run' : `${n} runs`);
  const bat = b.runsBat === 6 ? 'six' : b.runsBat === 4 ? 'four' : runs(b.runsBat);
  if (b.wicket) {
    const how = { bowled: 'bowled', caught: 'caught', lbw: 'lbw', stumped: 'stumped', runout: 'run out' }[b.wicket.type];
    return `wicket: ${b.wicket.playerOut} ${how}${b.totalRuns > 0 ? `, ${runs(b.totalRuns)} counted` : ''}`;
  }
  switch (b.extrasType) {
    case 'wide':
      return b.extrasRuns > 1 ? `wide, ${runs(b.extrasRuns)} in total` : 'wide';
    case 'noball':
      return b.runsBat > 0 ? `no-ball, and ${bat} off the bat` : 'no-ball';
    case 'bye':
      return `${runs(b.extrasRuns)} in byes`;
    case 'legbye':
      return `${runs(b.extrasRuns)} in leg byes`;
    case null:
      return bat;
  }
}

/** Lines per outcome. {b} batter, {o} bowler, {f} fielder, {p} player out, {n} runs. */
const LINES = {
  dot: ['{o} keeps it tight and {b} cannot get it away.', 'Solid defence from {b}. No run.', '{b} finds the fielder off {o}. No run.', 'Good length from {o}, and {b} lets it settle.', '{o} beats the push from {b}. No run.', '{b} blocks it back to {o}.'],
  one: ['{b} works {o} away for a single.', 'Pushed into the gap by {b} for a single.', '{b} takes a quick single off {o}.', 'A single to {b}, and the strike rotates.', '{b} nudges {o} off the pads for 1.'],
  some: ['{b} finds the gap off {o} and they run {n}.', 'Good running! {n} more to {b}.', '{b} places it well and comes back for {n}.', '{o} is worked away by {b} for {n}.'],
  four: ['Four! {b} finds the rope off {o}.', '{b} times it sweetly off {o} for four.', 'Too much width from {o}, and {b} puts it away for four.', 'Four more to {b}. That raced to the fence.', '{b} pierces the field for four.'],
  six: ['Six! {b} launches {o} into the stands.', '{b} gets hold of {o} and it sails over the rope for six.', 'Six more to {b}! Clean as you like off {o}.', 'That is huge from {b}. Six.', '{o} overpitches and {b} sends it for six.'],
  wide: ['{o} strays down the side. Wide.', 'Too far across from {o}, and it is called wide.', 'Wide from {o}. {b} leaves it alone.'],
  wideRuns: ['Wide from {o}, and it gets away: {n} runs in all.', '{o} sprays it wide and it costs {n}.'],
  noball: ['No-ball from {o}. A free hit is coming.', '{o} oversteps. No-ball, and a free hit to follow.'],
  noballRuns: ['No-ball from {o}, and {b} hits it for {n} as well.', '{o} oversteps and {b} takes {n} off the bat.'],
  bye: ['Past everyone! Byes taken off {o}: {n}.', 'It beats {b} and the keeper. Byes: {n}.'],
  legbye: ['Off the pads of {b}. Leg byes: {n}.', '{o} finds the pad and they steal leg byes: {n}.'],
  bowled: ['Bowled! {o} gets through {p}.', '{o} beats the swing of {p}. Bowled.', 'Timber! {o} has bowled {p}.'],
  caught: ['Caught! {p} is gone, taken by {f} off {o}.', '{p} picks out {f}, and {o} has the wicket.', 'In the air, and caught by {f}. {o} removes {p}.'],
  caughtBowled: ['Caught and bowled! {o} takes a sharp chance to remove {p}.', '{p} hits it straight back, and {o} holds on. Caught and bowled.'],
  lbw: ['Lbw! {o} traps {p} in front.', '{p} is hit on the pad and given lbw. {o} strikes.'],
  stumped: ['Stumped! {p} is drawn out by {o}, and {f} does the rest.', '{f} whips off the bails. {p} is stumped off {o}.'],
  runout: ['Run out! {f} leaves {p} short of the crease.', 'Trouble between the wickets: {p} is run out by {f}.', '{p} is run out. Sharp work from {f}.'],
} as const;

function kindOf(b: Ball): keyof typeof LINES {
  if (b.wicket) return b.wicket.type === 'caught' && b.wicket.fielder === b.bowler ? 'caughtBowled' : b.wicket.type;
  if (b.extrasType === 'wide') return b.extrasRuns > 1 ? 'wideRuns' : 'wide';
  if (b.extrasType === 'noball') return b.runsBat > 0 ? 'noballRuns' : 'noball';
  if (b.extrasType) return b.extrasType;
  return b.runsBat === 0 ? 'dot' : b.runsBat === 1 ? 'one' : b.runsBat === 4 ? 'four' : b.runsBat === 6 ? 'six' : 'some';
}

/** A line built only from facts. The same ball always gets the same line. */
export function commentaryTemplate(b: Ball): string {
  const lines = LINES[kindOf(b)];
  // Spread neighbouring balls over the list, so two dots in a row read differently.
  const line = lines[(b.seq * 7 + b.over) % lines.length]!;
  const n = b.extrasType && b.extrasType !== 'noball' ? b.extrasRuns : b.runsBat;
  const values = { b: b.batter, o: b.bowler, f: b.wicket?.fielder ?? 'the field', p: b.wicket?.playerOut ?? b.batter, n };
  return line.replace(/\{([bofpn])\}/g, (_, key: keyof typeof values) => String(values[key]));
}

/** Words that claim an outcome, and when the claim is true. */
const CLAIMS: [RegExp, (b: Ball) => boolean][] = [
  [/\b(six|sixer|maximum|into the (stands|crowd))\b/, (b) => b.runsBat === 6],
  [/\b(four)\b/, (b) => b.runsBat === 4],
  [/\b(boundary|over the (rope|ropes|fence)|(to|finds|reaches|past|through|beats) the (rope|ropes|fence))\b/, (b) => b.runsBat === 4 || b.runsBat === 6],
  [/\b(wicket|dismiss\w*|departs?|gone|walks? back|breakthrough|(is|gets?|given|he's) out|out!|removes?|strikes)\b/, (b) => b.wicket !== null],
  [/\b(bowled|timber|castled|clean bowls)\b/, (b) => b.wicket?.type === 'bowled' || (b.wicket?.type === 'caught' && b.wicket.fielder === b.bowler)],
  [/\b(caught|catch|catches)\b/, (b) => b.wicket?.type === 'caught'],
  [/\b(lbw|leg before|plumb)\b/, (b) => b.wicket?.type === 'lbw'],
  [/\b(stumped|stumping)\b/, (b) => b.wicket?.type === 'stumped'],
  [/\brun[ -]out\b/, (b) => b.wicket?.type === 'runout'],
  [/\b(dot|no runs?|scoreless|blocks?|blocked|defends?|defended|beaten|misses|missed)\b/, (b) => b.runsBat === 0],
  [/\bsingle\b/, (b) => b.runsBat === 1 || (b.runsBat === 0 && b.extrasRuns === 1 && b.extrasType !== 'wide')],
  [/\bwides?\b(?! (of|open|long|mid))/, (b) => b.extrasType === 'wide'],
  [/\b(no[ -]ball|oversteps?|overstepped)\b/, (b) => b.extrasType === 'noball'],
  [/\bfree[ -]hit\b/, (b) => b.freeHit || b.extrasType === 'noball'],
  [/\bleg[ -]byes?\b/, (b) => b.extrasType === 'legbye'],
  [/(?<!leg[ -])\bbyes?\b/, (b) => b.extrasType === 'bye'],
];
/** Claims about anything beyond this one ball. We did not supply them, so they are invented. */
const UNKNOWABLE =
  /\b(fift(y|ies)|centur\w+|ton|hat[ -]?trick|maiden|duck|record|career|histor\w+|milestone|debut|consecutive|back[ -]to[ -]back|in a row|partnership|stand of|moves? (on )?to|reach\w*( his)? \d+|now on|target|chase|win|wins|won|lose|lost|series|tournament|drop(s|ped)?|review\w*|umpire|injur\w*|kph|mph|km|metres?|meters?|yards?|today|last (ball|over|match)|again|another|off the mark|open(s|ed)? (his|the) (account|scoring)|yet|still|continues?|keeps (going|coming))\b/;
/** Where the ball went is not in our data either. */
const FIELD_POSITION =
  /\b(covers?|extra[ -]cover|point|square|mid[ -]?(wicket|on|off)|long[ -](on|off|leg)|fine leg|leg side|off side|third( man)?|slips?|gully|deep|infield|outfield|straight down|down the ground)\b/;
/** What a line about this kind of ball has to mention, or it hides the only thing that matters. */
const MUST_MENTION: [(b: Ball) => boolean, RegExp][] = [
  [(b) => b.wicket !== null, /\b(wicket|out|gone|dismiss\w*|bowled|caught|lbw|leg before|stumped|departs?|removes?|catch|catches)\b/],
  [(b) => b.wicket === null && b.runsBat === 6, /\b(six|6|sixer|maximum)\b/],
  [(b) => b.wicket === null && b.runsBat === 4, /\b(four|4|boundary)\b/],
  [(b) => b.extrasType === 'wide' && !b.wicket, /\bwide\b/],
  [(b) => b.extrasType === 'noball' && !b.wicket, /\bno[ -]ball|oversteps?/],
  [(b) => b.extrasType === 'bye' || b.extrasType === 'legbye', /\bbyes?\b/],
];
const BATTER_ONLY = 'hits|drives|smashes|launches|pulls|cuts|sweeps|flicks|lofts|slams|punches|whips|nudges|works|pushes|taps|blocks|defends|swings|carves|edges|guides';
const BOWLER_ONLY = 'bowls|delivers|traps|strikes|removes|dismisses|oversteps|sprays|strays|beats';

/** True only if the line says nothing that this ball's facts do not support. */
export function isTrueToBall(line: string, b: Ball): boolean {
  if (!isPlainLine(line) || wordCount(line) > MAX_WORDS) return false;
  const names = [b.batter, b.bowler, b.wicket?.playerOut, b.wicket?.fielder].filter((n): n is string => Boolean(n));
  if (!onlyTheseNames(line, names)) return false;
  if (!numbersIn(line).every((n) => [b.runsBat, b.extrasRuns, b.totalRuns].includes(n))) return false;

  const lower = line.toLowerCase();
  if (UNKNOWABLE.test(lower) || FIELD_POSITION.test(lower)) return false;
  if (CLAIMS.some(([words, holds]) => words.test(lower) && !holds(b))) return false;
  if (MUST_MENTION.some(([applies, words]) => applies(b) && !words.test(lower))) return false;

  // Right names in the wrong roles are still wrong.
  const last = (name: string) => name.split(' ').at(-1)!;
  const says = (pattern: string) => new RegExp(pattern).test(line);
  if (says(`${last(b.bowler)} (${BATTER_ONLY})\\b`) || says(`${last(b.batter)} (${BOWLER_ONLY})\\b`)) return false;
  return !says(`${last(b.batter)} to (\\S+ )?${last(b.bowler)}\\b`);
}
