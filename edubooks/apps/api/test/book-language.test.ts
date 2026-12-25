/* The book AI knows each book's language and subject, and which standards to compare it with. */
import { detectLanguage, standardsGuide, subjectKind } from '../src/ai/book-language';
import { cleanAbout } from '../src/ai/book-guide';

describe('book language', () => {
  it('takes the language from the subject or title first', () => {
    expect(detectLanguage('Arabic', 'لغتي الجميلة', '').code).toBe('ar');
    expect(detectLanguage('Languages', 'Mon premier livre de français', 'The cat is on the mat and the dog is in the house').code).toBe('fr');
    expect(detectLanguage('German', 'Hallo!', '')).toMatchObject({ code: 'de', native: 'Deutsch', from: 'subject' });
  });

  it('reads the pages when the subject does not say: script and common words', () => {
    expect(detectLanguage('Reading', 'Book 1', 'قرأ الولد الكتاب في المدرسة ثم ذهب إلى البيت مع أمه وأبيه وأخته الصغيرة').code).toBe('ar');
    expect(detectLanguage('Reading', 'Book 1', 'یہ میری کتاب ہے۔ میں اسکول جاتا ہوں اور وہاں پڑھتا ہوں۔ ہمارے استاد بہت اچھے ہیں').code).toBe('ur');
    const fr = 'Je suis dans la classe avec les enfants. Elle est contente et il est grand. Le chat est sur la table et les livres sont dans le sac pour la leçon du matin.';
    expect(detectLanguage('Reading', 'Book 1', fr)).toMatchObject({ code: 'fr', from: 'pages' });
    const de = 'Ich bin in der Schule und das ist mein Buch. Die Kinder sind mit dem Lehrer auf dem Hof und wir spielen zu Hause nicht mit der Katze, ein Hund ist da.';
    expect(detectLanguage('Reading', 'Book 1', de).code).toBe('de');
    expect(detectLanguage('Science', 'Science 3', 'Plants need water and light to grow. What do you see in the picture? This is the root of the plant and it is in the soil with the seeds.').code).toBe('en');
    expect(detectLanguage(null, null, '')).toMatchObject({ code: 'en', from: 'default' });
  });

  it('knows the kind of subject', () => {
    expect(subjectKind('Mathematics')).toBe('math');
    expect(subjectKind('الرياضيات')).toBe('math');
    expect(subjectKind('Science')).toBe('science');
    expect(subjectKind('Computer Science')).toBe('computing');
    expect(subjectKind('French')).toBe('language');
    expect(subjectKind('English Language Arts')).toBe('language');
    expect(subjectKind('Islamic Education')).toBe('religion');
    expect(subjectKind('Art')).toBe('arts');
  });

  it('suggests the frameworks that fit the subject and language', () => {
    const fr = standardsGuide({ code: 'fr', name: 'French', native: 'Français', rtl: false }, 'language', 'Grade 2');
    expect(fr).toMatch(/CECRL \/ CEFR/); expect(fr).toMatch(/DELF Prim/); expect(fr).toContain('Français');
    expect(standardsGuide({ code: 'de', name: 'German', native: 'Deutsch', rtl: false }, 'language')).toMatch(/Fit in Deutsch/);
    expect(standardsGuide({ code: 'ar', name: 'Arabic', native: 'العربية', rtl: true }, 'language')).toMatch(/UAE Ministry of Education Arabic/);
    expect(standardsGuide({ code: 'en', name: 'English', native: 'English', rtl: false }, 'language')).toMatch(/Cambridge English/);
    expect(standardsGuide({ code: 'en', name: 'English', native: 'English', rtl: false }, 'math')).toMatch(/Common Core State Standards for Mathematics/);
    expect(standardsGuide({ code: 'ar', name: 'Arabic', native: 'العربية', rtl: true }, 'science')).toMatch(/NGSS/);
  });

  it('keeps the book-language version of "About this book" only for a book that is not in English', () => {
    const native = { introduction: 'Un livre joyeux.', learning: ['Lire des mots'], skills: ['Lecture'], standards: [{ name: 'CECRL A1', detail: 'Unités 1–4' }], level: 'A1' };
    expect(cleanAbout({ introduction: 'x', language: 'fr', native: { ...native, lang: 'fr' } }).native).toMatchObject({ lang: 'fr', name: 'French', rtl: false, introduction: 'Un livre joyeux.', level: 'A1' });
    expect(cleanAbout({ introduction: 'x', language: 'ar', native: { ...native, lang: 'ar' } }).native).toMatchObject({ lang: 'ar', rtl: true });
    expect(cleanAbout({ introduction: 'x', language: 'en', native: { ...native, lang: 'en' } }).native).toBeNull();
    expect(cleanAbout({ introduction: 'x', language: 'xx', native: { ...native, lang: 'xx' } })).toMatchObject({ language: null, native: null });
    expect(cleanAbout({ introduction: 'x', language: 'fr', native: { lang: 'fr' } }).native).toBeNull();
  });
});
