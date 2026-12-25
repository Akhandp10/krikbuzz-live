import { expect, test } from 'vitest';
import { isClearlyAbusive } from '../../src/chat/local-filter.js';

const ABUSIVE = {
  english: [
    'fuck you', 'what the f u c k', 'F.U.C.K off', 'fuuuuuck this', 'fu ck you', 'you f*cking idiot', 'f**k off', 'sh1t bowler',
    'you are a piece of sh!t', 'b1tch please', 'bullshit umpire', 'motherfucker', '@sshole', 'a s s h o l e', 'ｆｕｃｋ', 'fúck',
    'f\u200buck', 'you bastard', 'kill yourself', 'I will kill you', "i'll kill you after the match", 'kys', 'dirty whore', 'retard captain',
  ],
  hinglish: [
    'madarchod', 'madar chod', 'm a d a r c h o d', 'bhenchod kya shot', 'BEHENCHOD', 'bhen chod', 'bhosdike', 'bhosadi ke', 'chutiya bowler', 'ch*tiya',
    'chuuutiya', 'chutiye captain', 'gandu', 'g4ndu', 'gaandu saala', 'randi', 'harami umpire', 'kutte ki tarah', 'kaminey', 'bsdk', 'b c', 'mc bc',
    'teri maa ki chut', 'jaan se maar dunga tujhe', 'haramzade', 'lodu',
  ],
  hindi: [
    'मादरचोद', 'भेनचोद', 'बहनचोद है ये', 'चूतिया अंपायर', 'चुतिया', 'चूूूतिया', 'भोसड़ी के', 'गांडू', 'गां डू', 'रंडी', 'हरामी', 'हरामज़ादे', 'कुत्ते',
    'कमीने', 'जान से मार दूंगा',
  ],
};
const INNOCENT = {
  english: [
    'he killed that ball', 'what a bomb', 'Bumrah destroyed them', 'murdered it over cover', 'that ball was a beast', 'shot!', 'What a shot!!!',
    'Harshit is bowling well', 'Akshit to Dikshit', 'Gandhi stadium', 'chutney and samosa break', 'Cook drives', 'class act', 'assassin of spinners',
    'pass the ball', 'he is 50* now', '455/7 declared', '4 5 5 what an over', '1 4 4 6', '100% out', 'they will kill the chase', 'we will beat them',
    'I will kill for tickets', 'Scunthorpe', 'the pitch is dead', 'die hard fan', 'B Kumar to C Roy', 'M S Dhoni style', 'as good as it gets', 'Rand is falling',
    'cocktail of slower balls', 'execute the yorker', 'savage hitting', 'ripped through the middle order',
  ],
  hinglish: [
    'kya chhakka maara', 'chakka!', 'chhakke pe chhakka', 'phod diya', 'maar dala bowler ko', 'tod diya stump', 'aag laga di', 'kya maara hai yaar',
    'chot lagi hai usko', 'jaan laga di', 'usne ball ko maar maar ke', 'sabse zyada run kisne banaye', 'gend bahar gayi', 'dhoti khol di',
    'bahut accha bhai', 'behen bhi dekh rahi hai', 'maa kasam kya catch', 'randhawa is good', 'kute nahi', 'bawal match',
  ],
  hindi: [
    'क्या छक्का मारा', 'छक्का', 'मार डाला', 'गेंद बाहर गई', 'शानदार चौका', 'गांधी मैदान', 'विकेट उड़ा दिया', 'आग लगा दी', 'क्या कैच है', 'धो डाला गेंदबाज को',
    'चोट लगी है', 'सबसे ज्यादा रन किसने बनाए', 'बहन भी देख रही है', 'जान लगा दी',
  ],
};

for (const [language, messages] of Object.entries(ABUSIVE)) {
  test.each(messages)(`blocks ${language}: %s`, (text) => expect(isClearlyAbusive(text)).toBe(true));
}
for (const [language, messages] of Object.entries(INNOCENT)) {
  test.each(messages)(`allows ${language}: %s`, (text) => expect(isClearlyAbusive(text)).toBe(false));
}
