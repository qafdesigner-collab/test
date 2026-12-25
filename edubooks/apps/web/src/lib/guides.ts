/**
 * Getting started: the training parts for each role and the steps of their tours.
 * A step points at a menu link (`href`) or at any element (`sel`); with neither it is shown in the middle of the screen.
 * `go` opens a page before the step is shown.
 */
export interface TourStep { href?: string; sel?: string; go?: string; title: string; text: string }
export interface GuidePart { id: string; emoji: string; title: string; text: string; go: string; steps: TourStep[] }
export type GuideRole = 'TEACHER' | 'SCHOOL_ADMIN' | 'PARENT' | 'STUDENT';

const T = '/teacher', S = '/school', P = '/parent', L = '/learn';

export const GUIDES: Record<GuideRole, { home: string; start: string; intro: string; parts: GuidePart[] }> = {
  TEACHER: {
    home: T, start: `${T}/start`,
    intro: 'Your classroom on Knowledge Gate: books, lesson plans, homework, exams, games and messages for your classes.',
    parts: [
      { id: 'basics', emoji: '🏠', title: 'Your dashboard and messages', go: T, text: 'Where to start each day, how to read messages and notifications.', steps: [
        { href: T, title: 'Dashboard', text: 'Your day at a glance: classes, work to mark, upcoming lessons and news.' },
        { href: `${T}/messages`, title: 'Messages', text: 'Chat with students, parents and colleagues. You can also send voice messages.' },
        { href: `${T}/mail`, title: 'Mail', text: 'Your school mail: letters, meeting invites and messages to whole groups.' },
        { href: `${T}/timeline`, title: 'Timeline', text: 'Share news and photos with your classes and parents.' },
        { sel: '[aria-label^="Notifications"]', title: 'Notifications', text: 'The bell shows new homework, messages and reminders.' },
      ] },
      { id: 'books', emoji: '📚', title: 'Books and the whiteboard', go: `${T}/books`, text: 'Open your books, teach from them on the live whiteboard.', steps: [
        { href: `${T}/books`, title: 'My books', text: 'Every book your school has for your classes. Open a book to read it page by page, with audio and activities.' },
        { href: `${T}/whiteboard`, title: 'Whiteboard', text: 'Write on a blank board or over a book page. Press “Start live” and your students see it — you can even speak live.' },
        { href: `${T}/book-work`, title: 'Book work', text: 'See what students drew and traced on book pages.' },
      ] },
      { id: 'planning', emoji: '🗓️', title: 'Lesson planning', go: `${T}/plans`, text: 'Plan lessons and your week, check the calendar and timetable.', steps: [
        { href: `${T}/plans`, title: 'Lesson planner', text: 'Make lesson plans from the book: choose book, part, lesson and pages. Tick “Also put it on my weekly plan”.' },
        { href: `${T}/timetable`, title: 'Timetable', text: 'Your periods for each day.' },
        { href: `${T}/calendar`, title: 'Academic calendar', text: 'Holidays, exams and school events.' },
      ] },
      { id: 'homework', emoji: '📝', title: 'Homework, tests and exams', go: `${T}/assessments`, text: 'Give homework, build tests, mark and print results.', steps: [
        { href: `${T}/assessments`, title: 'Assessments', text: 'Make homework and tests for a class, with a timer if you like. Marking is quick, with stickers and voice feedback.' },
        { href: `${T}/questions`, title: 'Question bank', text: 'Keep your questions to use again in tests and exams.' },
        { href: `${T}/exams`, title: 'Exams', text: 'Question papers (print or online) and marks-only school exams. Marks sheet for the whole class: type the marks, print it, or fill it in Excel and upload it.' },
        { href: `${T}/grading`, title: 'Grading', text: 'Your own grading system, and result formulas that combine exams, homework and attendance. The “How it works” tab explains it step by step, with examples to try and ready-made formulas.' },
        { href: `${T}/seating`, title: 'Seating plans', text: 'Draw your classroom: drag desks and tables into place, then drag your students onto their seats. Your plans are saved in your account; the class teacher chooses the class plan, which students see as “My seat”.' },
        { href: `${T}/checklists`, title: 'Checklists', text: 'Quick skill checklists for your class.' },
      ] },
      { id: 'ai', emoji: '✨', title: 'AI helpers', go: `${T}/ai`, text: 'Let the AI draft plans, questions and worksheets from your books.', steps: [
        { href: `${T}/ai`, title: 'AI assistant', text: 'Ask for a lesson plan, questions or a worksheet. The AI uses your book pages and shows where each answer comes from. Always check before you use it.' },
        { href: `${T}/tutor`, title: 'Ask Owl', text: 'See how students use Owl, the AI tutor, and what they ask.' },
      ] },
      { id: 'class', emoji: '👩‍🏫', title: 'Your classes and reports', go: `${T}/classes`, text: 'Students, attendance, progress and reports.', steps: [
        { href: `${T}/classes`, title: 'Classes & reports', text: 'Your students, groups, report cards and progress graphs.' },
        { href: `${T}/attendance`, title: 'Attendance', text: 'Take attendance in a few taps each day.' },
        { href: `${T}/insights`, title: 'Insights', text: 'Who needs help, who is doing well, and how the class is moving.' },
        { href: `${T}/compare`, title: 'Compare classes', text: 'See your classes side by side.' },
      ] },
      { id: 'fun', emoji: '🏆', title: 'Games, rewards and competitions', go: `${T}/games`, text: 'Keep children motivated.', steps: [
        { href: `${T}/games`, title: 'Games', text: 'Give learning games for a lesson — children earn stars.' },
        { href: `${T}/rewards`, title: 'Class rewards', text: 'Set class goals and rewards the class works towards together.' },
        { href: `${T}/competitions`, title: 'Competitions', text: 'See who entered school competitions and vote.' },
      ] },
      { id: 'training', emoji: '🎓', title: 'Teacher Training', go: `${T}/training`, text: 'Professional development courses, and short courses from your publisher on teaching with the books.', steps: [
        { href: `${T}/training`, title: 'Teacher Training', text: 'Professional development courses and short courses on using the platform. Finish a course to get your certificate.' },
        { href: `${T}/publisher`, title: 'Our publisher', text: 'Contact details and documents from your publisher.' },
      ] },
    ],
  },
  SCHOOL_ADMIN: {
    home: S, start: `${S}/start`,
    intro: 'You run your school on Knowledge Gate: people, classes, book licences and school life.',
    parts: [
      { id: 'basics', emoji: '🏠', title: 'Overview and insights', go: S, text: 'Your school at a glance.', steps: [
        { href: S, title: 'Overview', text: 'Numbers for your school: people, licences in use, activity and what needs attention.' },
        { href: `${S}/insights`, title: 'Insights', text: 'How classes and subjects are doing, and where help is needed.' },
        { href: `${S}/compare`, title: 'Compare classes', text: 'Classes side by side.' },
      ] },
      { id: 'people', emoji: '👥', title: 'Teachers, students and parents', go: `${S}/teachers`, text: 'Add people, give logins and print login cards.', steps: [
        { href: `${S}/teachers`, title: 'Teachers', text: 'Add teachers one by one or from Excel. “Download logins” prints login cards with QR codes.' },
        { href: `${S}/students`, title: 'Students', text: 'Add students, put them in classes and print their login cards.' },
        { href: `${S}/parents`, title: 'Parents', text: 'Parent accounts are linked to their children.' },
      ] },
      { id: 'classes', emoji: '🏫', title: 'Classes, timetable and attendance', go: `${S}/classes`, text: 'Set up the school year.', steps: [
        { href: `${S}/classes`, title: 'Classes', text: 'Make classes and sections, put in students and choose their teachers.' },
        { href: `${S}/timetable`, title: 'Timetable', text: 'Periods for every class and teacher.' },
        { href: `${S}/attendance`, title: 'Attendance', text: 'Attendance of the whole school.' },
        { href: `${S}/calendar`, title: 'Academic calendar', text: 'Holidays, exams and events for everyone.' },
      ] },
      { id: 'books', emoji: '📚', title: 'Book licences', go: `${S}/licences`, text: 'Give books to classes in one click.', steps: [
        { href: `${S}/licences`, title: 'Book licences', text: 'Tick the books, then “Assign to class”: every student and the class teacher get a seat. New students in the class get the book by themselves.' },
        { href: `${S}/transfers`, title: 'Transfer requests', text: 'Move a seat from one student to another (needs publisher approval).' },
      ] },
      { id: 'learning', emoji: '📝', title: 'Exams, checklists and AI', go: `${S}/exams`, text: 'Learning across the school.', steps: [
        { href: `${S}/exams`, title: 'Exams', text: 'Exams and results of all classes, with a marks sheet to print, fill in Excel and upload.' },
        { href: `${S}/grading`, title: 'Grading', text: 'The school’s grading system (grades, points, pass mark) and result formulas. Start with the “How it works” tab: a short guide with examples to try.' },
        { href: `${S}/seating`, title: 'Seating plans', text: 'Every class’s seating plan and class teacher at a glance. Choose each class’s class teacher on its page under Classes.' },
        { href: `${S}/checklists`, title: 'Checklists', text: 'Skill checklists across classes.' },
        { href: `${S}/ai`, title: 'AI', text: 'Choose how teachers use the AI assistant.' },
        { href: `${S}/tutor`, title: 'Ask Owl', text: 'Switch on Owl, the AI tutor for students, and set a daily limit.' },
      ] },
      { id: 'community', emoji: '🎉', title: 'Timeline, rewards and competitions', go: `${S}/timeline`, text: 'School life for students and parents.', steps: [
        { href: `${S}/timeline`, title: 'Timeline', text: 'School news and photos for teachers, students and parents.' },
        { href: `${S}/rewards`, title: 'Class rewards', text: 'The rewards classes can choose from.' },
        { href: `${S}/fame`, title: 'Hall of Fame', text: 'Celebrate brilliant students and achievements. You decide who can see it.' },
        { href: `${S}/competitions`, title: 'Competitions', text: 'Start singing, art or spelling competitions. Students enter, people vote, you announce winners.' },
        { href: `${S}/messages`, title: 'Messages & mail', text: 'Talk to teachers and parents.' },
      ] },
      { id: 'training', emoji: '🎓', title: 'Teacher Training', go: `${S}/training`, text: 'Check that your teachers complete their training.', steps: [
        { href: `${S}/training`, title: 'Teacher Training', text: 'Assign courses, follow training compliance and mark written work. The Platform courses tab shows how far each teacher has got with the short courses and with “Getting started”.' },
        { href: `${S}/publisher`, title: 'Our publisher', text: 'Contact details and documents from your publisher.' },
      ] },
    ],
  },
  PARENT: {
    home: P, start: `${P}/start`,
    intro: 'Follow your child’s learning: homework, progress, school news and messages to teachers.',
    parts: [
      { id: 'child', emoji: '👧', title: 'Your child’s progress', go: P, text: 'Homework, results, attendance and stars.', steps: [
        { go: P, title: 'Your home page', text: 'Each of your children has a card with homework, results, attendance and stars. Choose a child at the top if you have more than one.' },
        { sel: 'a[href^="/parent/week"]', go: P, title: 'This week', text: 'A summary of the week: what your child learned and did. You also get it every Friday.' },
      ] },
      { id: 'talk', emoji: '💬', title: 'Messages and mail', go: `${P}/messages`, text: 'Talk to your child’s teachers.', steps: [
        { href: `${P}/messages`, title: 'Messages', text: 'Write to your child’s teachers. You can send voice messages too.' },
        { href: `${P}/mail`, title: 'Mail', text: 'Letters and invitations from the school.' },
        { sel: '[aria-label^="Notifications"]', title: 'Notifications', text: 'The bell tells you about new results, messages and news.' },
      ] },
      { id: 'school', emoji: '🏫', title: 'School news and celebrations', go: P, text: 'Timeline, competitions and the Hall of Fame.', steps: [
        { sel: 'a[href="/parent/timeline"]', go: P, title: 'Timeline', text: 'News and photos from the school and the class.' },
        { sel: 'a[href="/parent/competitions"]', go: P, title: 'Competitions', text: 'See competitions and how your child did.' },
      ] },
    ],
  },
  STUDENT: {
    home: L, start: `${L}/start`,
    intro: 'Hello! Here you read your books, do homework, play games and collect stars.',
    parts: [
      { id: 'home', emoji: '🏠', title: 'My home', go: L, text: 'Your homework and what to do today.', steps: [
        { href: L, title: 'Home', text: 'Your homework and news are here. Tap a homework card to start it.' },
        { sel: 'a[href="/learn/messages"]', title: 'Messages', text: 'Write to your teacher here.' },
      ] },
      { id: 'books', emoji: '📚', title: 'My books', go: `${L}/books`, text: 'Read and listen to your books.', steps: [
        { href: `${L}/books`, title: 'My Books', text: 'All your school books. Tap a book to read it — tap the speaker to listen.' },
      ] },
      { id: 'play', emoji: '🎮', title: 'Games and stars', go: `${L}/games`, text: 'Play learning games and win stars.', steps: [
        { href: `${L}/games`, title: 'Play', text: 'Learning games from your teacher. Every game gives you stars!' },
        { href: `${L}/me`, title: 'My Stars', text: 'Your stars, badges and level.' },
        { href: `${L}/timetable`, title: 'Timetable', text: 'Your lessons for each day.' },
      ] },
    ],
  },
};

export function guideRoleOf(roles: string[] | undefined): GuideRole | null {
  const r = roles ?? [];
  if (r.includes('SCHOOL_ADMIN')) return 'SCHOOL_ADMIN';
  if (r.includes('TEACHER')) return 'TEACHER';
  if (r.includes('STUDENT')) return 'STUDENT';
  if (r.includes('PARENT')) return 'PARENT';
  return null;
}

/** The first-login tour: one stop per training part. */
export function mainTour(role: GuideRole): TourStep[] {
  const g = GUIDES[role];
  return [
    { go: g.home, title: 'Welcome to Knowledge Gate! 👋', text: g.intro + ' This short tour shows you around.' },
    ...g.parts.map((p) => ({ ...p.steps[0], go: p.steps[0].go ?? (p.steps[0].href ? undefined : p.go), title: `${p.emoji} ${p.title}`, text: p.text + ' ' + p.steps[0].text })),
    { go: g.start, title: 'Now complete your training 🎓', text: 'On “Getting started” each part has a short “Show me” tour. Tick them all off. You can take this tour again at any time from the menu.' },
  ];
}
