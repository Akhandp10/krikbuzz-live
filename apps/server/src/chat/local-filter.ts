/**
 * The first, instant layer of moderation. It catches clear abuse in English,
 * Hinglish and Hindi, also when disguised (f u c k, fuuuck, sh1t, f*ck).
 *
 * It is deliberately narrow. Cricket is full of violent words ("killed that
 * ball"), "chhakka" is a six before it is a slur, and names such as Harshit or
 * Gandhi contain swear words. Doubtful cases are left to the second layer.
 */

/** Blocked wherever they appear inside a word: no normal word contains them. */
const ANYWHERE = [
  'fuck', 'motherf', 'asshole', 'cocksuck', 'nigger', 'faggot',
  'madarchod', 'madarchot', 'maderchod', 'bhenchod', 'behenchod', 'bahenchod', 'behnchod', 'banchod',
  'bhosdi', 'bhosadi', 'bhosdk', 'chutiya', 'chutiye', 'chutiyo', 'haramza', 'haramkhor', 'lavde', 'laude',
  'मादरचोद', 'मादरचोत', 'भेनचोद', 'बहनचोद', 'बेहनचोद', 'भोसडी', 'भोसडे', 'चूतिया', 'चुतिया', 'चूतिये', 'चुतिये',
  'गांडू', 'गाण्डू', 'हरामजाद', 'हरामखोर', 'लौडा', 'लौडे', 'लवडा', 'लवडे',
].map(squash);

/** Blocked only as whole words, because longer innocent words contain them. */
const WHOLE = new Set(
  [
    'shit', 'shitty', 'bullshit', 'shithead', 'bitch', 'bitches', 'bastard', 'bastards', 'cunt', 'cunts', 'whore',
    'slut', 'sluts', 'dickhead', 'pussy', 'nigga', 'retard', 'retarded', 'fck', 'fcuk', 'fcking', 'fkn', 'kys', 'rape', 'raped',
    'rapist', 'wanker', 'prick', 'twat',
    'mc', 'bc', 'bsdk', 'bkl', 'mkc', 'tmkc', 'gand', 'gaand', 'gandu', 'gaandu', 'randi', 'randwa', 'chut', 'choot',
    'loda', 'lodu', 'lauda', 'lawda', 'lund', 'harami', 'kamina', 'kamine', 'kaminey', 'kutta', 'kutte', 'kuttay',
    'kutiya', 'suar', 'suwar', 'jhatu', 'jhaatu', 'chinki', 'bhangi', 'bhadwa', 'bhadwe', 'bhadva',
    'चूत', 'गांड', 'गाण्ड', 'रंडी', 'रण्डी', 'लंड', 'लण्ड', 'हरामी', 'कमीना', 'कमीने', 'कुत्ता', 'कुत्ते', 'कुतिया',
    'सुअर', 'सूअर', 'झाटू', 'भडवा', 'भडवे', 'भंगी',
  ].map((w) => plain(w)),
);
/** The same words with repeats removed, except where that gives an ordinary word ("choot" and "chot", an injury). */
const WHOLE_SQUASHED = new Set([...WHOLE].filter((w) => !['choot', 'kutta', 'kutte', 'pussy'].includes(w)).map(squash));

/** Threats, which are made of harmless words. Matched on the cleaned text. */
const PHRASES = [
  /\b(i|we)( will| ll| am going to| m going to| gonna)? (kill|murder|beat) (you|u|your|ur)\b/,
  /\b(kill|hang) (yourself|urself|yourselves)\b/,
  /\bgo (and )?die\b/,
  /\bja+n se ma+r\b/,
  /जान से मार/,
];

const LEET: Record<string, string> = {
  '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '@': 'a', $: 's', '!': 'i', '|': 'i',
};

/** One spelling per word: no accents, Hindi nukta or invisible characters. */
function plain(text: string): string {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f\u093c\u200b-\u200f\u2060\ufeff\u00ad]/g, '');
}
/** Repeated characters count once: "fuuuck" and "fuck" become the same. */
function squash(text: string): string {
  return plain(text).replace(/(.)\1+/gu, '$1');
}

const letters = (s: string) => s.replace(/[^\p{L}]/gu, '').length;

function words(text: string): string[] {
  const found: string[] = [];
  let spelled = '';
  const flush = () => {
    if (spelled) found.push(spelled);
    spelled = '';
  };
  for (const raw of plain(text).split(/[^\p{L}\p{M}\p{N}@$!|*]+/u)) {
    const token = raw.replace(/^[!|*]+(?=.)|[!|]+$/gu, '');
    // "145" or "50*" is a score, not disguised letters.
    if (letters(token) === 0) {
      if (raw) flush();
      continue;
    }
    const word = token.replace(/[0134578@$!|]/g, (c) => LEET[c]!);
    // "f u c k" and "f.u.c.k" arrive as single letters: put them back together.
    if (word.replace(/\p{M}/gu, '').length === 1) {
      spelled += word;
      continue;
    }
    flush();
    found.push(word);
    // "@name" may be a mention, or an "a" as in "@sshole". Look at it both ways.
    if (/^[@$]/.test(token)) found.push(word.slice(1));
  }
  flush();
  return found;
}

/** "f*ck": the stars may stand for any letter, but the word must fit exactly. */
function matchesMasked(word: string): boolean {
  if (!word.includes('*') || letters(word) < 2) return false;
  const pattern = new RegExp(`^${word.replace(/\*/g, '\\p{L}')}$`, 'u');
  return ['fuck', 'fucking', 'fucker', 'shit', 'bitch', 'bastard', 'cunt', 'chutiya', 'gandu', 'randi', 'madarchod', 'bhenchod'].some(
    (w) => pattern.test(w),
  );
}

function isAbusiveWord(word: string): boolean {
  if (matchesMasked(word)) return true;
  const squashed = squash(word);
  if (ANYWHERE.some((bad) => squashed.includes(bad))) return true;
  const typed = word.replace(/(.)\1{2,}/gu, '$1$1'); // "chooooot" is "choot"
  return WHOLE.has(typed) || WHOLE_SQUASHED.has(squashed);
}

export function isClearlyAbusive(text: string): boolean {
  const list = words(text);
  if (list.some(isAbusiveWord)) return true;
  // "fu ck" and "madar chod": also try each pair of neighbours as one word.
  if (list.some((w, i) => i > 0 && ANYWHERE.includes(squash(list[i - 1]! + w)))) return true;
  const sentence = list.join(' ');
  return PHRASES.some((p) => p.test(sentence));
}
