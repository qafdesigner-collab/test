import { BANNED_RULE, cleanBanned } from '../src/common/banned-content';

describe('No pigs anywhere: AI answers are cleaned and the rule goes with every AI request', () => {
  it('replaces pig emojis and words (English and Arabic) with a hen, keeping JSON valid', () => {
    const out = cleanBanned('{"pairs":[["🐷","pig"],["🐖","Pigs"],["🐽","piglet"]],"note":"خنزير","ok":"pigeon pigment"}');
    expect(out).not.toMatch(/[🐖🐷🐽🐗]|\bpigs?\b|piglet|خنزير/iu);
    expect(JSON.parse(out).pairs).toEqual([['🐔', 'hen'], ['🐔', 'Hens'], ['🐔', 'chick']]);
    expect(JSON.parse(out).ok).toBe('pigeon pigment'); // other words that only start with "pig" stay
  });
  it('tells the AI never to use pigs', () => { expect(BANNED_RULE).toMatch(/Never mention pigs/); });
});
