import type { Player, Team } from '@krikbuzz/shared';

/** Fictional sides. Listed in batting order as "Name role". */
function team(name: string, short: string, lineup: string): Team {
  const players = lineup.split(',').map((entry): Player => {
    const words = entry.trim().split(' ');
    const role = words.pop() as Player['role'];
    return { name: words.join(' '), role };
  });
  return { name, short, players };
}

export const COMETS = team(
  'Konark Comets',
  'KCO',
  'Aarush Belwal bat, Devansh Kotwal bat, Ritvik Sanyal wk, Imaad Qazi bat, Tanay Phukan ar, Jaspreet Marwah ar, Nakul Thevar ar, Omkar Dighe bowl, Faizan Lodhi bowl, Yuvan Pillay bowl, Bikram Rongpi bowl',
);
export const METEORS = team(
  'Malwa Meteors',
  'MME',
  'Kiaan Solanki bat, Sarthak Uniyal bat, Advik Menon bat, Zubin Contractor wk, Parth Gohain ar, Harkirat Bedi ar, Lakshya Rane ar, Mohit Tanwar bowl, Eshan Kidwai bowl, Vetri Arasu bowl, Chirag Naskar bowl',
);
export const KITES = team(
  'Nilgiri Kites',
  'NLK',
  'Shaurya Kamat bat, Abeer Rizvi bat, Gautam Hazarika wk, Rehan Daruwala bat, Ishaan Padhi ar, Kabir Chugh ar, Dhruv Nambiar ar, Tejas Lokhande bowl, Samar Ansari bowl, Arnav Bisht bowl, Vihaan Kurup bowl',
);
export const FALCONS = team(
  'Thar Falcons',
  'THF',
  'Reyansh Shekhawat bat, Atharv Joglekar bat, Kunal Baruah bat, Neel Fernandes wk, Pranav Ahluwalia ar, Yash Mahato ar, Rudra Velu ar, Salman Mirza bowl, Hriday Gowda bowl, Ujjwal Tirkey bowl, Zain Merchant bowl',
);
