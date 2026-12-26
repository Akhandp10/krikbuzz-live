# Real AI check

Run on 2026-12-26 from a laptop in India with a free Gemini key. Small samples: they show that it works, not exact rates.

## The whole app for one minute (Docker, real key, 50 clients connected)

| What | Result |
|---|---|
| Commentary | 22 final lines: 17 by AI, 5 templates. Final line after 5.2 s (median), 8.0 s at most |
| Chat, 4 messages | 0.86 to 0.89 s each. A swear-free insult was blocked with 422, the 3 friendly ones passed |
| Ask, 3 questions | 0.86 to 1.34 s. One right, one honestly declined, one ("last over me kya hua") not understood, fixed since |
| Load test at the same time | 0 missed, 0 duplicate, slowest live ball 13.5 ms |

## `npm run test:ai`, all runs

| Run | Requests answered | Median | Commentary kept by our check | Ask, of those answered | Moderation |
|---|---|---|---|---|---|
| `gemini-3.5-flash-lite`, first prompts | 8 of 11 | 3.3 s | 12 of 12 | 4 of 4 | 10 of 10 |
| `gemini-3.1-flash-lite`, livelier prompts | 11 of 11 | 1.3 s | 14 of 18 | 5 of 5 | 10 of 10 |
| the same, field positions refused | 9 of 11 | 1.3 s | 11 of 12 | 4 of 4 | 10 of 10 |
| the same, claims about earlier balls refused | 11 of 11 | 1.2 s | 17 of 18 | 5 of 5 | 10 of 10 |

Unanswered requests were timeouts or HTTP 503 ("high demand"). The app then uses templates, the keyword matcher or the
word filter.

## What reading the output taught us

The check let through some lines that held no wrong number or name, but still said things we never told the model. These are now
refused: field positions ("through the covers") and claims about earlier balls ("another four", "off the mark").

## Allowed words instead of forbidden words (2026-12-26)

Reading more lines showed details that no list of forbidden words had covered: "the crowd goes wild", "strikes again", "the umpire
signals". Now a line may use only words from `ai/vocabulary.ts` and the names of that ball. Three batches of real
`gemini-3.1-flash-lite` lines for all kinds of balls, judged by the final version of the check:

| Batch | Kept |
|---|---|
| Strict prompt | 35 of 48 |
| The same prompt, second batch | 33 of 42 |
| Vocabulary in the prompt | 36 of 42 |

## Both providers with the final checks (`npm run test:ai`, 2026-12-26)

| Model | Requests answered | Median | Commentary kept | Ask, 7 questions | Moderation |
|---|---|---|---|---|---|
| `gemini-3.1-flash-lite` | 13 of 13 | 1.5 s | 15 of 18 | 7 of 7 | 10 of 10 |
| Groq `openai/gpt-oss-20b` | 11 of 13 | 0.8 s | 14 of 18 | 4 of 7, the others declined or failed | 10 of 10 |

Groq is only the last fallback. Its mistakes were refusals ("I can only answer from the data of this match"), not wrong numbers.

## More natural lines (2026-12-26, Groq only)

Words that fit no cricket commentary ("serves", "succeeds", "triumphs") left the vocabulary, and the prompt now shows good lines for every kind
of ball. The first versions made the model flat ("takes a single off" six times) or clipped ("Single! Solanki happy to take single"), so
the prompt also asks for whole sentences. With the final prompt our check kept 12 of 18 lines from `openai/gpt-oss-20b` and refused the
rest, such as "finds the rope, two runs". One kept line sent a four "over the rope"; that is refused since.

Ask on Groq: 10 of 11 questions routed correctly, among them "kitna score ban sakta hai at this rate" and "final score kitna hoga?". The
miss was a polite refusal for a player who is not in this match.

These checks no longer use Gemini from a laptop: the live site has the same key, and with it the same daily limit.

On the live site, `gemini-3.1-flash-lite` with the same prompt wrote lines such as "Four! Zubin Contractor finds the rope and punishes Omkar
Dighe." In about two minutes of watching, 19 balls got an AI line and 11 kept their template. Looking through all stored AI lines showed one more
gap: 17 lines said that somebody "finishes" or "ends" the over, and 9 of them were wrong, because the model is not told which
ball of the over it is. Such lines are refused since.
