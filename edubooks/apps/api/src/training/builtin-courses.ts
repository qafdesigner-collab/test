/**
 * Built-in platform courses: short courses on using the books and Knowledge Gate.
 * They describe the menus as they are; keep them in step when a menu item is renamed or moved.
 * Installed once for each publisher (see TrainingInstaller); a course the publisher deletes is not put back.
 */
export interface BuiltinLesson { title: string; kind: 'TEXT' | 'QUIZ'; minutes: number; body?: string; quiz?: { q: string; options: string[]; answer: number }[] }
export interface BuiltinCourse { key: string; title: string; description: string; audience: 'TEACHER' | 'SCHOOL_ADMIN'; color: string; lessons: BuiltinLesson[] }

const text = (title: string, minutes: number, body: string): BuiltinLesson => ({ title, kind: 'TEXT', minutes, body: body.trim() });
const quiz = (minutes: number, qs: [string, string[], number][]): BuiltinLesson => ({ title: 'Quick check', kind: 'QUIZ', minutes, quiz: qs.map(([q, options, answer]) => ({ q, options, answer })) });

export const BUILTIN_TRAINING: BuiltinCourse[] = [
  // ------------------------------------------------------------------ teachers
  { key: 'P-T01', title: 'Your day on Knowledge Gate', audience: 'TEACHER', color: '#4f46e5',
    description: 'Start here. Where to begin each day, how to read messages, mail and notifications, and how to share news with your classes.',
    lessons: [
      text('Your dashboard', 4, `
The Dashboard is the first page you see after you sign in. It shows your day at a glance: your classes, work waiting to be marked, upcoming lessons and school news.

Try it:
1. Open Dashboard from the menu.
2. Look at the work waiting to be marked. Click an item to open it.
3. Use “Find a page…” at the top of the menu to jump to any page by typing its name.

Tip: the menu is grouped (Teach, Tests & marks, My day, Messages, Rewards & events). Click a group to open it.`),
      text('Messages, mail and notifications', 5, `
Messages: chat with students, parents and colleagues. You can also send voice messages.
Mail: your school mail for letters, meeting invites and messages to whole groups.
Notifications: the bell at the top of the page shows new homework, messages and reminders.

Good habits:
• Check the bell at the start and the end of the school day.
• Use Messages for short, quick questions and Mail for letters that need to be kept.
• Keep messages to parents short, polite and about learning.`),
      text('Timeline: sharing news with classes and parents', 4, `
The Timeline is where you share news and photos with your classes and their parents.

Before you post:
• Follow your school’s policy on photos of children. If in doubt, ask your school admin first.
• Write one clear sentence about what the class learned or did.
• Check who will see the post before you share it.`),
      text('Getting started and your tour', 3, `
“Getting started” (at the bottom of the menu) has short training parts. Each part has a “Show me” tour that points at the real buttons on the page.

Tick off every part: your school admin can see how far you have got. You can take the tour again at any time.`),
      quiz(3, [
        ['Where do you see new homework, messages and reminders?', ['The bell (notifications) at the top', 'The Timeline', 'The Question bank'], 0],
        ['Which is best for a letter or meeting invite that must be kept?', ['A voice message', 'Mail', 'A Timeline post'], 1],
        ['What should you check before posting photos of children on the Timeline?', ['Nothing, all photos are fine', 'Your school’s policy on photos', 'Only the photo size'], 1],
      ]),
    ] },
  { key: 'P-T02', title: 'Teaching from your digital books', audience: 'TEACHER', color: '#0f766e',
    description: 'Open your books, teach from them on the live whiteboard, and see what students did on the book pages.',
    lessons: [
      text('Opening a book', 4, `
My books lists every book your school has for your classes.

1. Open My books from the menu.
2. Click a book to open it. Read it page by page, with audio and activities.
3. Use the bookmark to come back to a page later.

If a book you expect is missing, ask your school admin: books reach a class through the school’s book licences.`),
      text('The live whiteboard', 5, `
The Whiteboard lets you write on a blank board or over a book page.

1. Open Whiteboard and choose a blank board or a book page.
2. Write, draw and highlight while you explain.
3. Press “Start live”: your students see the board on their screens. You can also speak live.

Tip: prepare the pages before the lesson so the class does not wait.`),
      text('Book work and stories', 4, `
Book work shows what students drew and traced on book pages. Use it to see who has done the activity and who needs help.

Stories holds the story books and story packs available to your classes. Use them for reading time, homework or a reward at the end of the week.`),
      quiz(3, [
        ['How does a book reach your class?', ['Through the school’s book licences', 'Teachers upload it', 'Students buy it in the app'], 0],
        ['What does “Start live” on the Whiteboard do?', ['Prints the board', 'Shows your board on students’ screens', 'Deletes the board'], 1],
        ['Where do you see what students traced on book pages?', ['Book work', 'Attendance', 'Mail'], 0],
      ]),
    ] },
  { key: 'P-T03', title: 'Planning your lessons and week', audience: 'TEACHER', color: '#c2410c',
    description: 'Make lesson plans from the book, put them on your weekly plan, and keep an eye on your timetable and the school calendar.',
    lessons: [
      text('The lesson planner', 6, `
The Lesson planner makes plans straight from the book.

1. Open Lesson planner.
2. Choose the book, the part, the lesson and the pages.
3. Write your aims, activities and homework.
4. Tick “Also put it on my weekly plan” to place it in your week.

Tip: the AI assistant can draft a plan for you, but you decide what goes into it.`),
      text('Timetable and academic calendar', 4, `
Timetable: your periods for each day.
Academic calendar: holidays, exams and school events.

Before planning a new unit, check the calendar for holidays and exam weeks so the plan fits the real number of lessons.`),
      quiz(3, [
        ['What do you choose first in the Lesson planner?', ['The book, part, lesson and pages', 'The exam date', 'The seating plan'], 0],
        ['Which tick puts a lesson plan into your week?', ['“Also put it on my weekly plan”', '“Start live”', '“Download logins”'], 0],
        ['Where do you find holidays and exam weeks?', ['Academic calendar', 'Question bank', 'Book work'], 0],
      ]),
    ] },
  { key: 'P-T04', title: 'Homework, tests and exams', audience: 'TEACHER', color: '#b91c1c',
    description: 'Give homework and tests, keep a question bank, run exams with a marks sheet, and understand how grades and results are worked out.',
    lessons: [
      text('Homework and tests (Assessments)', 6, `
Assessments is where you make homework and tests for a class, with a timer if you like.

1. Open Assessments and make a new one for a class.
2. Add questions, or pick them from your Question bank.
3. Publish it when you are ready. Students see it on their home page.
4. Mark the work. Marking is quick, with stickers and voice feedback.`),
      text('The question bank', 4, `
The Question bank keeps your questions so you can use them again in tests and exams.

Good habits:
• Save a question after you have used it and checked it works.
• Give it a clear name and topic so you can find it next term.`),
      text('Exams and the marks sheet', 6, `
Exams has question papers (printed or online) and marks-only school exams.

The marks sheet shows the whole class. You can:
• type the marks on screen,
• print the sheet, or
• fill it in Excel and upload it.`),
      text('Grading and result formulas', 5, `
Grading holds the grading system (grades, points, pass mark) and result formulas that combine exams, homework and attendance.

Start with the “How it works” tab: it explains the system step by step, with examples to try and ready-made formulas.`),
      quiz(4, [
        ['Where do you make homework for a class?', ['Assessments', 'Timeline', 'Seating plans'], 0],
        ['Which is NOT a way to enter marks on the marks sheet?', ['Type them on screen', 'Fill it in Excel and upload it', 'Send them by voice message'], 2],
        ['Where is the grading system explained step by step?', ['The “How it works” tab in Grading', 'The Timeline', 'My books'], 0],
        ['What can a result formula combine?', ['Exams, homework and attendance', 'Only attendance', 'Only the last test'], 0],
      ]),
    ] },
  { key: 'P-T05', title: 'Using the AI helpers well', audience: 'TEACHER', color: '#7c3aed',
    description: 'Let the AI assistant draft plans, questions and worksheets from your books, and see how students use Owl, the AI tutor.',
    lessons: [
      text('The AI assistant', 6, `
The AI assistant drafts lesson plans, questions and worksheets. It uses your book pages and shows where each answer comes from.

1. Open AI assistant.
2. Say what you need: the class, the book lesson and the kind of material.
3. Read the draft and check it against the book.
4. Change anything that is wrong or does not suit your class, then use it.

Always check before you use AI material. You are responsible for what reaches your students.`),
      text('Ask Owl, the AI tutor', 4, `
Owl is the AI tutor that students can ask about their books. Your school decides whether Owl is switched on and sets a daily limit.

In Ask Owl (AI tutor) you see how students use Owl and what they ask. Use it to spot topics the class finds hard and come back to them in your lesson.`),
      quiz(3, [
        ['What must you always do with AI material before using it?', ['Check it', 'Print it', 'Share it on the Timeline'], 0],
        ['Where does the AI assistant take its answers from?', ['Your book pages, and it shows where', 'Random websites', 'Other schools’ exams'], 0],
        ['Who switches Owl on and sets its daily limit?', ['The school', 'Each student', 'The parents'], 0],
      ]),
    ] },
  { key: 'P-T06', title: 'Your classes: attendance, reports and insights', audience: 'TEACHER', color: '#0e7490',
    description: 'Take attendance, read reports and progress, see who needs help, and set up seating plans and skill checklists.',
    lessons: [
      text('Classes, reports and attendance', 5, `
Classes & reports: your students, groups, report cards and progress graphs.
Attendance: take attendance in a few taps each day.

Tip: take attendance at the start of the first lesson, every day. Result formulas can use it.`),
      text('Insights and comparing classes', 4, `
Insights shows who needs help, who is doing well, and how the class is moving.
Compare classes puts your classes side by side.

Use them before a parent meeting or when you plan extra support.`),
      text('Seating plans and checklists', 5, `
Seating plans: draw your classroom, drag desks and tables into place, then drag your students onto their seats. Your plans are saved in your account. The class teacher chooses the class plan, which students see as “My seat”.

Checklists: quick skill checklists for your class. Tick skills as children show them.`),
      quiz(3, [
        ['Where do you see who needs help in your class?', ['Insights', 'Mail', 'Stories'], 0],
        ['Who chooses the seating plan that students see as “My seat”?', ['The class teacher', 'Each student', 'The publisher'], 0],
        ['What are Checklists for?', ['Quick skill checklists for the class', 'Book licences', 'Exam papers'], 0],
      ]),
    ] },
  { key: 'P-T07', title: 'Motivating learners: games, rewards and competitions', audience: 'TEACHER', color: '#be185d',
    description: 'Give learning games, set class goals and rewards, and take part in school competitions and the Hall of Fame.',
    lessons: [
      text('Games and stars', 4, `
Games: give learning games for a lesson. Children earn stars as they play.

Tip: give a short game after a new lesson to practise it, not instead of the lesson.`),
      text('Class rewards, competitions and the Hall of Fame', 5, `
Class rewards: set class goals and rewards the class works towards together.
Competitions: see who entered school competitions and vote.
Hall of Fame: celebrates brilliant students and achievements.

Reward effort and progress, not only the highest marks, so every child has a chance.`),
      quiz(2, [
        ['What do children earn by playing learning games?', ['Stars', 'Book licences', 'Certificates of attendance'], 0],
        ['Class rewards are…', ['goals the class works towards together', 'exam papers', 'login cards'], 0],
      ]),
    ] },

  // ------------------------------------------------------------------ school admins
  { key: 'P-S01', title: 'Setting up your school', audience: 'SCHOOL_ADMIN', color: '#334155',
    description: 'Add teachers, students and parents, give logins, make classes, and set the timetable and the academic calendar.',
    lessons: [
      text('Teachers, students and parents', 6, `
Teachers: add teachers one by one or from Excel. “Download logins” prints login cards with QR codes.
Students: add students, put them in classes and print their login cards.
Parents: parent accounts are linked to their children.

Order that works well: classes first, then teachers, then students, then parents.`),
      text('Classes, timetable and calendar', 6, `
Classes: make classes and sections, put students in them and choose their teachers. Choose each class’s class teacher on its page.
Timetable: periods for every class and teacher.
Academic calendar: holidays, exams and events for everyone.
Attendance: attendance of the whole school.`),
      quiz(3, [
        ['What does “Download logins” give you?', ['Login cards with QR codes', 'A list of books', 'Exam results'], 0],
        ['Where do you choose a class’s class teacher?', ['On the class page under Classes', 'In Mail', 'In Stories'], 0],
        ['Parent accounts are…', ['linked to their children', 'shared by all parents', 'made by the publisher only'], 0],
      ]),
    ] },
  { key: 'P-S02', title: 'Book licences and transfers', audience: 'SCHOOL_ADMIN', color: '#0f766e',
    description: 'Give books to classes in one click, and move a seat from one student to another.',
    lessons: [
      text('Assigning books to classes', 5, `
Book licences: tick the books, then press “Assign to class”. Every student and the class teacher get a seat. New students who join the class get the book by themselves.

Check the number of seats in use on the Overview page.`),
      text('Transfer requests', 4, `
Transfer requests move a seat from one student to another, for example when a student leaves. A transfer needs your publisher’s approval.`),
      quiz(2, [
        ['What happens when a new student joins a class that has a book assigned?', ['They get the book by themselves', 'You must buy a new book', 'Nothing, they never get it'], 0],
        ['Who approves a seat transfer?', ['The publisher', 'The student', 'The parent'], 0],
      ]),
    ] },
  { key: 'P-S03', title: 'Running learning and school life', audience: 'SCHOOL_ADMIN', color: '#7c3aed',
    description: 'Exams and grading across the school, AI settings, Owl, the Timeline, competitions and following your teachers’ training.',
    lessons: [
      text('Exams and grading', 5, `
Exams: exams and results of all classes, with a marks sheet to print, fill in Excel and upload.
Grading: the school’s grading system (grades, points, pass mark) and result formulas. Start with the “How it works” tab.`),
      text('AI and Ask Owl', 4, `
AI: choose how teachers use the AI assistant.
Ask Owl (AI tutor): switch on Owl, the AI tutor for students, and set a daily limit.`),
      text('School life', 4, `
Timeline: school news and photos for teachers, students and parents.
Class rewards: the rewards classes can choose from.
Hall of Fame: celebrate brilliant students and achievements. You decide who can see it.
Competitions: start singing, art or spelling competitions. Students enter, people vote, you announce winners.`),
      text('Following your teachers’ training', 4, `
Teacher Training shows training compliance, lets you assign courses and mark written work. The Platform courses tab shows how far each teacher has got with these short courses and with “Getting started”.`),
      quiz(3, [
        ['Where do you set a daily limit for Owl?', ['Ask Owl (AI tutor)', 'Book licences', 'Timetable'], 0],
        ['Who decides who can see the Hall of Fame?', ['You, the school', 'Every student', 'Nobody'], 0],
        ['Where do you see how far teachers have got with these platform courses?', ['Teacher Training → Platform courses', 'Mail', 'Seating plans'], 0],
      ]),
    ] },
];
