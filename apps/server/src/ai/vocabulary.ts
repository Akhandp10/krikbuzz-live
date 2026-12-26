/**
 * The only words a commentary line may use, besides the names of that ball's players.
 *
 * We know who bowled, who batted and the result. How it happened, we do not know. A list
 * of forbidden words (keeper, edge, covers, yorker, again ...) can never be complete, so
 * this is the other way round: a detail we never supplied has no word to be said with.
 * A word that is missing here costs one AI line. A word too many can let a lie through,
 * so before adding one, ask whether it could describe something we do not know.
 */
const WORDS = `
a an and as at after against all also am are away be because been before both but by can did do does down each even every everything
for from go goes going had has have he her here hers him his how if in into is it its just made make makes making me much my no
not nothing now of off on one onto or our out over own right she so some such than that the their them then there these they this
those through time to too under up us very was we well were what when where which while who whole will with without you your

ball balls batter batters batting bowler bowlers bowling bowl bowls delivery over run runs scoring score scores scored scorer game
match cricket team side wicket wickets catch catches caught bowled lbw stumped crease rope ropes stumps wide no-ball ball bye byes leg single
double couple boundary four six maximum free hit dismissal decision

add adds added adding allow allows allowed answer answers answered battle battles bring brings celebrate celebrates claim claims
claimed collect collects collected come comes concede concedes conceded contest control controls cost costs deal deals deliver delivers
denied denies deny dominate dominates duel earn earns earned end ends enjoy enjoys face faces facing feel feels fight fights find finds found gain
gains gather get gets getting gift gifts give gives given giving goes got grab grabs handle handles help helps hold holds keep keeps
kept lead leads leave leaves let lets like look looks love loves manage manages must need needs offer offers pay pays pick picks
picked play plays played pocket pockets post posts prevail prevails produce produces punish punishes puts put remove removes respond responds reward
rewards says see sees send sends sent settle settles share shares show shows stand stands stay stays stop stops strike strikes
struck succeed succeeds take takes taken taking trade trades trap traps try tries turn turns wait waits walk walks want wants watch watches welcome work works

blast blasts blasted crunch crunches crush crushes hammer hammers hammered hits launch launches power powers slam slams smash smashes
smashed smack smacks thump thumps

absolute absolutely amazing awesome bad battling big bold brave breakthrough brilliant brilliantly bright calm calmly careful carefully classy
clear clearly composed confident confidently cool crucial delight delighted delightful despair disappointed disappointing disappointment
disaster drama dramatic emphatic energy excellent excitement exciting extra extras fabulous fantastic fierce fiery fine firm firmly focus focused force
forceful fun giant glorious glory good great grit hard heartbreak honours huge important impressive incredible intense intensity joy key
little lovely magnificent massive mighty mistake moment moments momentum mood neat neatly nerve nerves nice oh patience patient patiently perfect pleased pressure
proud pure quality quiet quietly real relief respect safe safely sensational sheer simple small smart solid special spectacular spirit splendid
steady stern strong strongly stunning style success successful successfully superb sure tense tension terrific test thrill thrilled thrilling tight tough
treat triumph trouble unhappy valuable verdict vital wasted what wonderful wow yes

any conceding punished working mounting celebrating celebrated fighting holding taking looking feeling
quite very happy happily frustrates frustrated frustrating build builds result mount mounts suffer suffers busy indeed secure secures
serve serves triumphs finish finishes finished things clears forces count counts trouble middle luck lucky unlucky
only remain remains maintain maintains total two three powerful charge call respects struggle struggles
gone goes departs depart dismissed dismisses dismiss falls fall done costly penalty generous discipline disciplined
`;

const allowed = new Set(WORDS.split(/\s+/).filter(Boolean));
export const isVocabulary = (word: string) => allowed.has(word);
/** For the prompt: a writer who knows the rule breaks it less often. */
export const vocabularyList = [...allowed].sort().join(' ');

/** The words of a line that are neither in the vocabulary nor part of an allowed name. */
export function unknownWords(line: string, names: readonly string[]): string[] {
  const nameParts = new Set(names.flatMap((n) => n.toLowerCase().split(' ')));
  const words = line.toLowerCase().replace(/no[ -]balls?/g, 'no-ball').match(/no-ball|\p{L}+(?:['’]\p{L}+)?/gu) ?? [];
  return words
    .map((w) => w.replace(/['’]s$/, ''))
    .filter((w) => !allowed.has(w) && !nameParts.has(w));
}
