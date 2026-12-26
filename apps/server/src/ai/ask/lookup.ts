import type { MatchState } from '@krikbuzz/shared';

const tokens = (text: string): string[] => text.toLowerCase().match(/\p{L}+/gu) ?? [];

/** At most one letter wrong, missing, extra or swapped. Enough for typos, too little to confuse two players. */
function almost(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  const [restA, restB] = [a.slice(i), b.slice(i)];
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  );
}

/** The player with most words in the text, or null if there is none or it is unclear which one. */
export function findPlayer(state: MatchState, text: string): string | null {
  const said = tokens(text);
  const scored = state.teams
    .flatMap((t) => t.players.map((p) => p.name))
    .map((name) => ({ name, hits: tokens(name).filter((part) => said.some((w) => almost(w, part))).length }))
    .filter((p) => p.hits > 0)
    .sort((a, b) => b.hits - a.hits);
  if (!scored[0] || scored[0].hits === scored[1]?.hits) return null;
  return scored[0].name;
}

/** Exactly two players named in the text, in the order they appear. */
export function findPair(state: MatchState, text: string): [string, string] | null {
  const said = tokens(text);
  const named = state.teams
    .flatMap((t) => t.players.map((p) => p.name))
    .map((name) => ({ name, at: said.findIndex((w) => tokens(name).some((part) => almost(w, part))) }))
    .filter((p) => p.at >= 0)
    .sort((a, b) => a.at - b.at);
  return named.length === 2 ? [named[0]!.name, named[1]!.name] : null;
}

/** Index of the team mentioned by name, part of its name, or short name. */
export function findTeam(state: MatchState, text: string): 0 | 1 | null {
  const said = tokens(text);
  const mentioned = state.teams.map((t) => [...tokens(t.name), t.short.toLowerCase()].some((part) => said.includes(part)));
  return mentioned[0] === mentioned[1] ? null : mentioned[0] ? 0 : 1;
}
