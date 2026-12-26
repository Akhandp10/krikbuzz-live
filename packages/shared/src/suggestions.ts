import type { Score } from './match.js';

/**
 * Questions worth asking right now. They follow the match, and each of them can be
 * answered at that moment: a test puts all of them through the real answer code.
 */
export function suggestQuestions(score: Score | null): string[] {
  if (!score) return [];
  if (score.result) {
    return ['Who won?', 'Who was the top scorer?', 'Best bowler of the match?', 'Which over had the most runs?', 'How many boundaries were hit?'];
  }
  if (score.inningsEnded) {
    return ['What is the target?', 'Who is the top scorer?', 'Best bowler so far?', 'Which over had the most runs?'];
  }
  const { striker, bowler } = score;
  const duel = bowler && `${striker.name} against ${bowler.name}?`;
  const started = score.overs !== '0.0';
  const questions =
    score.target === null
      ? [
          started && 'What is the projected score?',
          'Who is batting now?',
          duel,
          score.wickets > 0 ? 'Fall of wickets?' : 'What is the partnership?',
          started ? 'Who is the top scorer?' : 'What happened on the last ball?',
        ]
      : ['How many runs do they need?', duel, started && 'What is the projected score?', 'Who is the top scorer?', 'What happened in the last over?'];
  return questions.filter((q): q is string => Boolean(q));
}

const DUEL = /^\p{L}+ \p{L}+ against \p{L}+ \p{L}+\?$/u;
const FIXED = new Set([
  'Who won?', 'Who was the top scorer?', 'Best bowler of the match?', 'Which over had the most runs?', 'How many boundaries were hit?',
  'What is the target?', 'Who is the top scorer?', 'Best bowler so far?', 'What is the projected score?', 'Who is batting now?',
  'Fall of wickets?', 'What is the partnership?', 'What happened on the last ball?', 'How many runs do they need?', 'What happened in the last over?',
]);
/** One of our own questions, also if the match has moved on since it was shown. */
export const isSuggestion = (question: string) => FIXED.has(question) || DUEL.test(question);
