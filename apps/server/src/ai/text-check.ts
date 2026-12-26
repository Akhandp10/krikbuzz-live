/**
 * Checks on text written by an LLM. They answer two questions: does it contain a
 * number we did not supply, and does it name somebody we did not supply?
 *
 * They are strict: when in doubt the text is refused and a template is used. A
 * dull line is fine, a wrong statistic is not.
 */

const UNITS = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS = [
  'zeroth', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth',
  'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth',
];
const NUMBER_WORDS = new Map<string, number>([
  ...UNITS.map((w, i) => [w, i] as const),
  ...TENS.map((w, i) => [w, 20 + 10 * i] as const),
  ...ORDINALS.map((w, i) => [w, i] as const),
  ['nil', 0], ['once', 1], ['single', 1], ['twice', 2], ['double', 2], ['couple', 2], ['pair', 2], ['brace', 2], ['thrice', 3],
  ['triple', 3], ['treble', 3], ['dozen', 12], ['hundred', 100], ['thousand', 1000], ['sixer', 6], ['fours', 4], ['sixes', 6],
  ['ones', 1], ['twos', 2], ['threes', 3], ['singles', 1], ['doubles', 2],
]);

/** Every number in the text, in digits or words. "thirty-four" is 34, "3.2" is 3.2, "87/3" is 87 and 3. */
export function numbersIn(text: string): number[] {
  const found: number[] = [];
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/\d+(?:\.\d+)?/g)) found.push(Number(m[0]));
  const words = lower.match(/[a-z]+/g) ?? [];
  for (let i = 0; i < words.length; i++) {
    const value = NUMBER_WORDS.get(words[i]!);
    if (value === undefined) continue;
    const next = NUMBER_WORDS.get(words[i + 1] ?? '');
    if (value >= 20 && value < 100 && next !== undefined && next > 0 && next < 10) {
      found.push(value + next);
      i += 1;
    } else found.push(value);
  }
  return found;
}

export const onlyTheseNumbers = (text: string, allowed: Iterable<number>): boolean => {
  const set = new Set(allowed);
  return numbersIn(text).every((n) => set.has(n));
};

/** Ordinary words that may start a sentence with a capital letter. Anything else there could be a name. */
const COMMON = new Set(
  `a an the that this those these there here it its he she they his her their him them what how who when where while with without and but
  or so as at in on into onto over under off of for from to up down out no not nothing never just only still now then again once
  after before between behind through past across around away back big huge massive little lovely superb brilliant great good
  fine nice neat clever smart sharp quick fast slow short full wide tight tidy clean clear easy hard soft firm solid strong powerful
  too solid timber four six lbw clean off run leg bye byes poor loose wild dot runs run wicket boundary maximum gone bowled caught stumped trapped edged driven cut pulled swept flicked pushed
  worked tapped blocked defended left played hit smashed hammered launched lofted slammed punched whipped guided nudged dabbed tucked
  beaten missed mistimed timed taken appeal drama trouble joy delight disaster relief pressure patience control class power timing
  another every all both more extra extras free innings team score bat ball pitch crowd stumps wow oh yes well straight simple smart
  steady calm cool bold brave safe lucky unlucky sadly finally suddenly deep high low direct perfect pure sheer total a`
    .split(/\s+/),
);

const partOf = (run: string[], name: string) => ` ${name} `.includes(` ${run.join(' ')} `);

/**
 * True if every capitalised word belongs to one of the allowed names. Neighbouring
 * words must come from the SAME name, so mixing two players into a new one fails.
 */
export function onlyTheseNames(
  text: string,
  allowed: readonly string[],
  isOrdinary: (word: string) => boolean = (word) => COMMON.has(word),
): boolean {
  // Another alphabet has no capitals to look for, so names could hide in it.
  if (/[^\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{Sc}]/u.test(text)) return false;
  interface Run {
    words: string[];
    startsSentence: boolean;
  }
  let run: Run | null = null;
  const runs: Run[] = [];
  let end = 0;
  for (const m of text.matchAll(/\p{L}+(?:['’]\p{L}+)?/gu)) {
    const between = text.slice(end, m.index);
    end = m.index + m[0].length;
    const word = m[0].replace(/['’]s$/, '');
    if (!/^\p{Lu}/u.test(word)) {
      run = null;
      continue;
    }
    if (run && between === ' ' && !/['’]s$/.test(text.slice(0, m.index).trimEnd())) run.words.push(word);
    else {
      run = { words: [word], startsSentence: m.index === 0 || /[.!?:]["'”’)]*\s+["'“‘(]*$/.test(text.slice(0, m.index)) };
      runs.push(run);
    }
  }
  const isName = (words: string[]) => words.length === 0 || allowed.some((name) => partOf(words, name));
  return runs.every(({ words, startsSentence }) => {
    if (isName(words)) return true;
    const [first, ...rest] = words as [string, ...string[]];
    const shouted = first.length > 1 && first === first.toUpperCase();
    return (startsSentence || shouted) && isOrdinary(first.toLowerCase()) && isName(rest);
  });
}

/** Plain text on one line, without links or markup. */
export const isPlainLine = (text: string) => text.trim().length > 0 && !/[\n\r<>{}[\]*_#`]|https?:|www\./i.test(text);
export const wordCount = (text: string) => text.trim().split(/\s+/).length;
