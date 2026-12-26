import type { Ball } from '@krikbuzz/shared';
import { describe, expect, test } from 'vitest';
import { commentaryTemplate, isTrueToBall } from '../../src/ai/commentary-text.js';
import { COMMENTARY_EXAMPLES } from '../../src/ai/commentary.js';
import { fillDraft, highlightCandidates, summaryFacts, summaryTemplate } from '../../src/ai/summary.js';
import { numbersIn, onlyTheseNames } from '../../src/ai/text-check.js';
import { play } from '../match-fixture.js';

describe('finding numbers', () => {
  test.each<[string, number[]]>([
    ['no numbers here', []],
    ['87/3 in 12.4 overs', [87, 3, 12.4]],
    ['thirty-four off twenty', [34, 20]],
    ['his 50th', [50]],
    ['his fiftieth of the year', []], // Caught by the list of invented claims instead.
    ['the third man, a couple, thrice', [3, 2, 3]],
    ['someone phoned often', []],
  ])('%s', (text, numbers) => expect(numbersIn(text)).toEqual(numbers));
});

describe('finding names', () => {
  const allowed = ['Kiaan Solanki', 'Jaspreet Marwah'];
  test.each([
    'Kiaan Solanki drives.', 'Solanki’s timing is lovely.', 'Four! Solanki finds the rope.', 'What a ball from Marwah.', 'WOW, Solanki!',
    'Marwah to Solanki, driven.',
  ])('allows: %s', (t) => expect(onlyTheseNames(t, allowed)).toBe(true));
  test.each([
    'Kohli drives.', 'Lovely from Kohli.', 'What a shot by Virat Kohli!', 'Kiaan Marwah drives.', 'Solanki Kohli drives.', 'Like Dhoni, Solanki finishes.',
    'KOHLI is here', 'Played at Eden Gardens.', 'सोलंकी का शॉट', 'Solanki и Кохли', 'Good. Tendulkar would be proud.',
  ])('refuses: %s', (t) => expect(onlyTheseNames(t, allowed)).toBe(false));
});

const base: Ball = {
  ...play(1, (_, balls) => balls.length === 1).balls[0]!,
  batter: 'Kiaan Solanki', nonStriker: 'Sarthak Uniyal', bowler: 'Jaspreet Marwah', runsBat: 0, extrasType: null, extrasRuns: 0,
  totalRuns: 0, wicket: null, freeHit: false,
};
const four: Ball = { ...base, runsBat: 4, totalRuns: 4 };
const six: Ball = { ...base, runsBat: 6, totalRuns: 6 };
const wide: Ball = { ...base, extrasType: 'wide', extrasRuns: 1, totalRuns: 1 };
const caught: Ball = { ...base, wicket: { type: 'caught', playerOut: 'Kiaan Solanki', fielder: 'Nakul Thevar' } };

describe('commentary must be true to its ball', () => {
  test.each<[string, Ball]>([
    ['Marwah gives nothing away, no run for Solanki.', base],
    ['Kiaan Solanki takes on Marwah and finds the rope, a brilliant four!', four],
    ['Solanki launches Marwah over the rope for a massive six!', six],
    ['Marwah gives away a wide, and Solanki is pleased.', wide],
    ['Solanki is caught by Thevar, and Marwah has his wicket!', caught],
  ])('accepts: %s', (line, ball) => expect(isTrueToBall(line, ball)).toBe(true));

  test('the examples in the prompt pass the same check', () => {
    const out = { playerOut: 'Kiaan Solanki' };
    const balls: Record<keyof typeof COMMENTARY_EXAMPLES, Ball> = {
      dot: base, four, six, wide,
      one: { ...base, runsBat: 1, totalRuns: 1 },
      two: { ...base, runsBat: 2, totalRuns: 2 },
      caught: { ...base, wicket: { ...out, type: 'caught', fielder: 'Neel Fernandes' } },
      bowled: { ...base, wicket: { ...out, type: 'bowled', fielder: null } },
      runout: { ...base, wicket: { ...out, type: 'runout', fielder: 'Neel Fernandes' } },
    };
    const refused = Object.entries(COMMENTARY_EXAMPLES).flatMap(([kind, lines]) => lines.filter((line) => !isTrueToBall(line, balls[kind as keyof typeof balls])));
    expect(refused).toEqual([]);
  });

  test.each<[string, string, Ball]>([
    ['words no commentator uses', 'Marwah serves it and succeeds, no run.', base],
    ['a triumph on every ball', 'Marwah triumphs, no run for Solanki.', base],
    ['six on a dot ball', 'Solanki smashes it for six!', base],
    ['boundary on a dot ball', 'Solanki finds the boundary.', base],
    ['wicket on a dot ball', 'Solanki is gone!', base],
    ['dot on a four', 'Solanki blocks, no run.', four],
    ['a four that hides itself', 'Solanki pushes it away nicely.', four],
    ['four called six', 'Solanki hits Marwah for six, over the rope.', four],
    ['a four that goes over the rope', 'Four! Solanki launches Marwah over the rope.', four],
    ['the end of an over', 'No run to finish the over from Marwah.', base],
    ['a wicket that hides itself', 'Solanki plays a loose shot to Marwah.', caught],
    ['the wrong dismissal', 'Solanki is bowled by Marwah!', caught],
    ['an invented total', 'Solanki hits four and moves to 87.', four],
    ['an invented total in words', 'Solanki hits four to reach thirty-one.', four],
    ['an invented speed', 'Marwah at 145 kph, and Solanki blocks.', base],
    ['an invented milestone', 'Solanki hits four to bring up his century!', four],
    // Details we never supply. The vocabulary has no words for them, so none has to be listed.
    ['the keeper', 'No run, and the keeper collects it.', base],
    ['an edge', 'Solanki gets an edge and it runs away for four!', four],
    ['a ball that beats the bat', 'Marwah beats the bat, no run.', base],
    ['a kind of shot', 'Solanki drives Marwah for four!', four],
    ['a kind of delivery', 'Marwah finds the yorker, no run for Solanki.', base],
    ['the length', 'Short from Marwah, and Solanki hits it for six!', six],
    ['a diving catch', 'Solanki is caught by a diving Thevar! Marwah has the wicket.', caught],
    ['the crowd', 'Solanki hits a six and the crowd goes wild!', six],
    ['a near miss', 'Solanki survives, no run from Marwah.', base],
    ['the weather', 'No run from Marwah under grey clouds.', base],
    ['a hit on a dot ball', 'Solanki hits it, but no run.', base],
    ['an invented direction', 'Solanki drives Marwah through the covers for four!', four],
    ['a claim about earlier balls', 'Solanki crunches another four off Marwah!', four],
    ['a claim about the innings', 'Solanki hits four to get off the mark.', four],
    ['an invented drop', 'Solanki is dropped, no run.', base],
    ['an invented player', 'Kohli drives Marwah for four.', four],
    ['a player of the match who is not in this ball', 'Uniyal drives Marwah for four.', four],
    ['two players mixed into one', 'Kiaan Marwah drives for four.', four],
    ['swapped roles', 'Solanki bowls and Marwah blocks.', base],
    ['swapped roles in short form', 'Solanki to Marwah, no run.', base],
    ['markup', 'Solanki hits <b>four</b> off Marwah.', four],
    ['a link', 'Solanki hits four, see https://example.com', four],
    ['another alphabet', 'सोलंकी का चौका, four!', four],
    ['too many words', `Solanki hits four ${'and on '.repeat(15)}`, four],
    ['nothing', ' ', base],
  ])('refuses %s', (_name, line, ball) => expect(isTrueToBall(line, ball)).toBe(false));

  test('every template passes the same check, over thousands of balls, and they vary', () => {
    const balls = Array.from({ length: 25 }, (_, seed) => play(seed, () => false).balls).flat();
    const wrong = balls.map((b) => [commentaryTemplate(b), b] as const).filter(([line, b]) => !isTrueToBall(line, b));
    expect(wrong.map(([line, b]) => `${line} | ${b.runsBat} ${b.extrasType} ${b.wicket?.type}`)).toEqual([]);
    const shapes = new Set(balls.map((b) => commentaryTemplate(b).replaceAll(b.batter, 'B').replaceAll(b.bowler, 'O')));
    expect(shapes.size).toBeGreaterThan(40);
    expect(balls.length).toBeGreaterThan(5000);
  });
});

describe('innings summary', () => {
  const { state } = play(4, () => false);
  const facts = summaryFacts(state, 2);
  const highlights = Object.keys(highlightCandidates(facts)).slice(0, 3);
  const good = '{batting_team} reached {total}, with {top_scorer} leading the way. {result}.';

  test('a good draft is filled with our phrases', () => {
    const filled = fillDraft({ summary: good, highlights }, facts)!;
    expect(filled.summary).toBe(`${facts.batting_team} reached ${facts.total}, with ${facts.top_scorer} leading the way. ${facts.result}.`);
    expect(filled.highlights).toHaveLength(3);
  });
  test.each<[string, string, string[]]>([
    ['its own number', '{batting_team} reached {total} with 14 sixes.', highlights],
    ['a number in words', '{batting_team} reached {total} after losing three early.', highlights],
    ['an invented player', '{batting_team} reached {total} thanks to Kohli.', highlights],
    ['a real player it was not asked to name', '{batting_team} reached {total}. Marwah was superb.', highlights],
    ['an unknown fact', '{batting_team} reached {total} and {strike_rate}.', highlights],
    ['a property of every object', '{batting_team} reached {total} {constructor}.', highlights],
    ['the result squeezed into a sentence', '{batting_team} reached {total}, leading to the {result}.', highlights],
    ['no total', 'A good innings from {batting_team}.', highlights],
    ['an invented event', '{batting_team} reached {total} despite a dropped catch.', highlights],
    ['two highlights', good, highlights.slice(0, 2)],
    ['the same highlight three times', good, [highlights[0]!, highlights[0]!, highlights[0]!]],
    ['its own highlight', good, [...highlights.slice(0, 2), 'Kohli made 100']],
    ['a very long text', `{total} ${'and so on '.repeat(30)}`, highlights],
  ])('refuses a draft with %s', (_name, summary, keys) => expect(fillDraft({ summary, highlights: keys }, facts)).toBeNull());

  test('the template always has three highlights and only true numbers', () => {
    for (let seed = 0; seed < 40; seed++) {
      const match = play(seed, () => false, 2);
      for (const innings of [1, 2] as const) {
        const { summary, highlights: list } = summaryTemplate(match.state, innings);
        const inn = match.state.innings[innings - 1]!;
        expect(new Set(list).size).toBe(3);
        expect(summary).toContain(`${inn.runs}/${inn.wickets}`);
        expect(summary).not.toContain('undefined');
      }
    }
  });
});
