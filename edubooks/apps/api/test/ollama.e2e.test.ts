import { nativeUrl, newer, OLLAMA_SUGGESTIONS } from '../src/ai/ollama.controller';

describe('Ollama manager helpers', () => {
  it('turns the OpenAI address into the native Ollama address', () => {
    expect(nativeUrl('http://localhost:11434/v1')).toBe('http://localhost:11434');
    expect(nativeUrl('http://10.0.0.5:11434/v1/')).toBe('http://10.0.0.5:11434');
    expect(nativeUrl(' https://ai.example.org ')).toBe('https://ai.example.org');
  });
  it('compares Ollama versions', () => {
    expect(newer('0.13.5', '0.6.2')).toBe(true);
    expect(newer('0.6.2', '0.6.2')).toBe(false);
    expect(newer('0.6.10', '0.6.9')).toBe(true);
    expect(newer('0.5.0', '0.6.0')).toBe(false);
  });
  it('suggests valid model names', () => {
    for (const s of OLLAMA_SUGGESTIONS) expect(s.model).toMatch(/^[a-zA-Z0-9][\w.\-:/]{0,119}$/);
  });
});
