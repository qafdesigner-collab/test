/**
 * House rule of the publisher: pigs never appear anywhere in Knowledge Gate — no word, picture, emoji or icon.
 * Every AI request carries this rule, and AI answers are cleaned in case a model still uses one.
 */
export const BANNED_RULE = 'Never mention pigs, piglets, pork, ham, bacon, boars or swine in any language, and never use a pig emoji or picture. When an animal is needed, use another one (for example a hen, cow, sheep, goat, camel, horse or duck).';

const EMOJI = /[\u{1F416}\u{1F437}\u{1F43D}\u{1F417}]/gu; // 🐖 🐷 🐽 🐗
const WORDS: [RegExp, string][] = [
  [/\bPiglets\b/g, 'Chicks'], [/\bpiglets\b/gi, 'chicks'], [/\bPiglet\b/g, 'Chick'], [/\bpiglet\b/gi, 'chick'],
  [/\bPigs\b/g, 'Hens'], [/\bpigs\b/gi, 'hens'], [/\bPig\b/g, 'Hen'], [/\bpig\b/gi, 'hen'],
  [/خنازير/g, 'دجاجات'], [/خنزير/g, 'دجاجة'],
];
/** Replaces pig emojis and words with a hen (keeps JSON valid: only plain words and emojis are swapped). */
export function cleanBanned(text: string): string {
  if (!text) return text;
  let t = text.replace(EMOJI, '🐔');
  for (const [re, by] of WORDS) t = t.replace(re, by);
  return t;
}
