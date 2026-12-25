# What's new in Knowledge Gate 1.6.6

## ✋ Drag and drop CD lessons
- Each lesson in a CD's list has a **⠿ handle**. Hold it and drag the lesson up or down: a purple line shows where it will go, with a label such as *“Lesson 2 → number 2”*. Let go to drop it there.
- **Several at once:** tick lessons, then drag any of the ticked ones by its handle. They all move together, in their own order.
- Works with a mouse, and with a finger on an iPad or tablet. Near the top or bottom of the screen the list scrolls by itself. **Esc** cancels a drag.
- Typing a number and **Move to number** still work as before.

# What's new in Knowledge Gate 1.6.5

## 🔢 Easier ordering of CD lessons
Putting the lessons (SWF files) of a CD in order is now quicker, also for long CDs.
- **Type the number:** each lesson's number is now a box. Type a new number and press Enter: the lesson moves to that place, and the lessons after it move one place down. Example: type **2** in lesson 28's box, and it becomes number 2.
- **Several at once:** tick lessons (Shift-click ticks a range), type the number in **Move to number** in the purple bar, and press **Go**. The ticked lessons go there together, in their own order. To top, Up, Down and To bottom still work as before.
- Typing a number in a ticked lesson's box moves all the ticked lessons there.
- A new order is saved in one go, so even a long CD is saved at once.

# What's new in Knowledge Gate 1.6.4

## 🔊 Flash sound on iPad: stronger fix and a Sound check page
Some iPads still had no Flash sound after 1.6.3. This update makes turning the sound on sturdier, and adds a page that shows exactly where the sound stops.
- **Sound check:** open **your-site/api/ruffle/sound-check** on the tablet (no login needed). It has three short tests: web sound, sound like a video, and a Flash tune in the real lesson player. Mark what you hear and send a screenshot of the result box to support.
- **Turning the sound on** now waits for a real tap (the kind of touch Safari accepts for sound) and starts the sound right then.
- **Mute switch / silent mode on older iPads** (before iPadOS 17): a silent sound now keeps playing in the background while a lesson is open, so Flash sound is not muted.
- **Flash inside a book page** (an HTML page with Flash in it): on a tablet the lesson waits for a press of its ▶ button, so its first sound is not lost.

# What's new in Knowledge Gate 1.6.3

## 🔊 Flash (SWF) sound on iPad and iPhone
Some Flash lessons, CDs and stories had no sound on an iPad. Safari keeps a page's sound off until the reader taps, and the lesson had already started silently, so the sound at its start (narration, songs) was lost. Each new lesson that a CD's menu opened started silent again.
- **"▶ Tap to start 🔊":** on an iPad or iPhone, a big button now appears when a Flash lesson has loaded. One tap turns the sound on and starts the lesson from the beginning, with its sound. Computers start straight away as before.
- **CDs keep their sound:** when a CD's menu opens a lesson (or the 🏠 / ◀ buttons are used), the lesson now opens in the same player, so the sound stays on with no extra tap.
- **Silent switch:** Flash sound now plays even when the iPad's ring / silent switch is on (like a video does).
- **Sound comes back** after the reader leaves the app or the tab and comes back to it.
- **FLV videos in CD zips:** `.flv` and `.f4v` video files (with their sound) are now kept when a CD or story zip is uploaded. They used to be left out as "not allowed". **Upload such a CD again** to add its videos.

# What's new in Knowledge Gate 1.6.2

## 📘 Parents can buy books online
Parents can now buy their child's school books online, the same way they buy stories.
- **Parents:** a new **Books** page shows the books on sale, with the books for the child's class first. Choose **Buy**, then pay by bank transfer (and send a photo of the receipt), by payment link, or by card, Apple Pay or Google Pay. A parent with more than one child chooses who the book is for.
- **When the payment is received** (the publisher presses **Money received**, or the card payment goes through), the child gets the book at once in **My books**, for the current school year. Parent and child are told.
- **Publisher:** the **Payments** page has a new **Books for parents** tab. Turn a book or bundle on and set its price for parents. Sales can see this tab; only publisher admins change it. Book payments appear in the Payments list with the stories.
- **Schools:** a bought book is the child's own. It is kept apart from the school's licences on the Book licences page, and the school cannot take it back or move it to another student (the publisher can).
- **Safety checks:** a book can't be bought twice for the same child, or when the school has blocked it, or when the school has no school year set up. If a payment is received but the school has no school year yet, the publisher is told and can press **Give the book** once the year is added.
- When online payment is off, parents see the books with the message *"Online payment is not available yet. Please contact your school, your teacher or the school admin."*

# What's new in Knowledge Gate 1.6.1

## 🎓 Teacher Academy and Teacher Training are now one place: Teacher Training
The menu now has a single **Teacher Training** item for teachers, school admins, the publisher team and the sales team.
- **Teachers and the sales team:** the professional development courses, your portfolio and certificates are on the same page. The short courses on using your books are in the new **Using the platform** tab.
- **School admins:** compliance, courses, assigning, marking, certificates, your questions and local policies, plus a **Platform courses** tab with who has done the short courses and the Getting started progress.
- **Publisher admins and editors:** the courses, question bank, analytics, enrolments, marking, certificates and settings, plus a **Platform courses** tab where you write the short courses and see who has done them.
- Old Teacher Academy links and bookmarks still work: they open the same page in Teacher Training.
- The default programme name on certificates is now “Teacher Training” and the first signer is the “Training Director”. If you changed these in the certificate settings, your own wording stays.

## 📘 10 new platform courses
Short courses on using the books and Knowledge Gate, each with reading lessons and a quick check (quiz). They are added for every publisher, already published. Publisher admins can edit, unpublish or delete any of them under **Teacher Training → Platform courses**. A course you delete is not added again.
- **For teachers (school admins see them too):** Your day on Knowledge Gate · Teaching from your digital books · Planning your lessons and week · Homework, tests and exams · Using the AI helpers well · Your classes: attendance, reports and insights · Motivating learners: games, rewards and competitions.
- **For school admins only:** Setting up your school · Book licences and transfers · Running learning and school life.

# What's new in Knowledge Gate 1.6.0

## 🎓 Teacher Academy: professional development for teachers
A new **Teacher Academy** gives teachers 15 built-in courses (118 modules) on three levels, with lessons, practice tasks, quizzes, a final assessment, a practical assignment and a certificate.
- **Level 1 · Essential:** Foundations of Effective Teaching · Classroom Management and Positive Behaviour · Lesson Planning · Assessment and Feedback · Safeguarding and Wellbeing · Inclusive Education.
- **Level 2 · Specialist:** Early Years and Play · Literacy Across the Curriculum · Supporting Learners with Additional Needs · Digital Learning · Wellbeing, Communication and Parent Partnerships.
- **Level 3 · Leadership & Management:** Instructional Leadership and Coaching · Leading Teams and Departments · School Improvement and Quality Assurance · Strategic Leadership and Governance.

Every module has short lessons with classroom examples and strategies, a case study, an activity, a printable worksheet, reflective journal questions, a summary and a quiz.

**Drafts until reviewed.** The built-in courses arrive as drafts. A publisher admin reads each one and presses **Approve and publish** before teachers can see it. Editors can change every part of a course: text, lessons, videos, PDF and PowerPoint files, questions and the assignment.

**For teachers** (Teacher Academy at the bottom of the menu):
- Courses are recommended for your role and career goals, and you can follow a four-stage career pathway.
- Learn in order or freely. You carry on where you stopped.
- Keep private notes and bookmarks.
- Quizzes have multiple-choice, true/false, multiple-answer, matching, scenario and written questions. The pass mark is 70% unless you change it.
- When you finish, you get a certificate with a unique number and a QR code. Anyone can check it at `/verify`.
- **My portfolio** holds your certificates, journal and results, and you can download it as a PDF.

**For school admins** (AI & training → Teacher Academy):
- See which teachers have finished their mandatory training, and download it as Excel or PDF.
- Assign courses to everyone, a department or one teacher, with a due date.
- Mark written answers and assignments, and keep certificate records.
- Hide a library course, or copy it to make your own version.
- Write your own courses and questions.
- Add **Local policies**: your own rules and contacts, shown next to the safeguarding and leadership courses. A policy is published only when it has a source and is marked as checked.

**For publisher staff:** manage courses, the question bank, reports across schools, enrolments, certificate settings (signatures, wording) and local policies. You can remove a built-in course, and restore it later.

**Sales team:** you see the Academy the way teachers do. There are no reports.

## 👥 Sales team changes
- Teacher Training shows for sales the way it shows for teachers, without the list of who completed it.
- Audit Log and Usage Insights no longer show for sales.

**Please note:** the Academy's own screens are in English, though course content can be in any language (Arabic courses show right-to-left). The certificates are the school's own records and are not accredited by any outside body. The built-in courses contain no videos or outside links; you can add your own.

# What's new in Knowledge Gate 1.5.16

## 🗂️ Tidier sidebars for super admin, sales, school admin and teacher
The long menus are now sorted into groups that open and close. No page was removed or renamed.
- **Super admin:** Dashboard, then Books & content · Schools & sales · Messages · Teachers & events · Reports · Settings. Settings holds users, team, company, branding, email, agreement, demo data, updates and backups.
- **Sales:** the Sales page at the top, then Schools & sales · Catalogue · Messages · Help for schools · Reports.
- **School admin:** Overview, then People · Daily school · Exams & results · Books & stories · Messages · Rewards & events · AI & training. Getting started is at the bottom.
- **Teacher:** Dashboard, My books and Classes & reports at the top, then Teach · Tests & marks · My day · Messages · Rewards & events. Training, Our publisher and Getting started are at the bottom.

How the menu works:
- **Find a page:** type a few letters in the search box at the top of the menu.
- **Groups:** the group with the page you're on opens by itself. Other groups stay open or closed as you left them on that device.
- **Red counts:** a closed group shows a count when something inside needs you: payment proofs to check, story requests, unread messages or mail.

# What's new in Knowledge Gate 1.5.15

## 🛍️ Story shop: children and parents see stories by level
- In a story's page (Story Library), turn on **In the story shop** and give it a **price** (AED). With no price, families can only ask the school for it.
- **Students** see a new shelf on their Stories page, **More stories to ask for**, grouped by level, with **🙋 Ask my school**.
- **Parents** have a new **📚 Stories** page with the same stories for each of their children. They can **Ask the school** or **Buy** the story.
- A story a child gets, whether bought or given by the school, is that child's own **story licence**. It opens on their Stories shelf like any other story.

## 🙋 Asking the school
The school admin sees **Story requests** on the school's Stories page. **Give the story** opens it for the student straight away, and it appears in the publisher's Payments page under *Given by schools* so the publisher can bill the school. **No** sends the family a reply.

## 💳 Payments (UAE)
The new **Payments** page for publisher admins and sales has two tabs.

**Ways to pay.** Each option shows only when you turn it on:
- **Bank transfer.** Enter your company account (account name, bank, IBAN, SWIFT); the IBAN is checked. The parent gets the account details and a payment reference (KG-XXXXXX) to write in the transfer. They then upload a photo or PDF of the receipt.
- **Payment link.** A pay-by-link page from your bank or payment app. The parent pays there and uploads the receipt.
- **Card, Apple Pay and Google Pay**, through **N-Genius (Network International)**, **Telr** or **Stripe**. The parent pays on the gateway's secure page and gets the story as soon as they come back. The gateway key is stored encrypted and only its last 4 characters are shown. Use test mode until the gateway approves your account, and **Test the saved keys** to check them.
- **Ask the school.** On by default.

**When online payment is off**, or no option is ready, parents see: *"Online payment is not available yet. Please contact your school, your teacher or the school admin."*

**Payments.** Receipts to check come first. Open the **Proof**, check your bank account, then press **Money received**. The child gets the story and the parent is told. **Reject** sends the parent your reason. Card payments have a **Check** button that asks the gateway again.

Publisher staff get a notification whenever a proof arrives.

# What's new in Knowledge Gate 1.5.14

## 📚 Story packs: a story with its puzzles, games, activities and flashcards, in levels
Upload one zip with the story in parts and everything that goes with it (Story Library → **Upload many (zip)**, or **Upload the story** on a story's page). It becomes **one story pack**:
- **Levels from the folders.** `Unit 1`, `Unit 2`, `Lesson 3`, `Level 4` or numbered folders become levels, in their number order. Rename them in the story's page.
- **Sections from the names.** Story parts are read one after the other. Folders and files named puzzle / jigsaw / match go under 🧩 Puzzles, game / quiz / play under 🎮 Games, activity / exercise / workbook under ✏️ Activities, flashcards / cards / words / vocab under 🃏 Flashcards, and PDF, Word and PowerPoint files under 📄 Worksheets. HTML games (a folder with `index.html`) work too.
- **Your logo opens and ends the story.** The zip's own logo, intro, start, end and menu files are left out. Each level's story starts with your opening screen (your logo from Branding) and ends with a **Well done!** screen with your logo, *Read again*, and the level's puzzles and games.
- **Fix anything by hand.** In the story's page, the **Story pack** section lists every item by level. Change its section or level, rename it, make it teachers only, or put a left-out file back.
- **Students** see the pack as levels: *Read the story*, then tiles for the activities, puzzles, games and flashcards, with a ✓ on what they did and a progress bar for the whole pack.

## 🗓️ Teachers decide when each level opens
On the teacher's **Stories** page, **Plan levels** on a story pack:
- A date for each level, or **Fill in the dates**: the first level on a day, then one level every day, every few days, every week or every 2 weeks.
- **Only after the level before is done**: the level opens when the student has done every item of the previous level.
- **Open now**, to open a level early.
- How many students finished each level.

Students see 🔒 *Opens Sat, 26 Dec* or 🔒 *Finish level 1 first*. A locked level cannot be opened before its time, not even with a copied link.

# What's new in Knowledge Gate 1.5.13

## 📦 A zip for one story: stories in units and parts
- **Upload the story as a zip.** In a story's page, **Upload the story** now also takes a `.zip`:
  - **A story in parts** (several SWF files, also in unit folders such as `Unit 1/Part 1.swf`, `Unit 2/Part 1.swf`) becomes **one story read page by page** with Back and Next, unit by unit and part by part ("Unit 1 · Part 2"). The worksheets, slides and audio in the zip become its resources, and a picture called `cover` becomes the cover.
  - **An app folder** (`.app`) works the same way as with Upload many (zip).
  - **A zip with one story file** (an SWF, MP4, PDF or slides) uses that file as the story, and the other files become its resources.
- **Add resources as a zip.** **Add resources** also takes a zip: every file in it becomes a resource, named after its folder and file ("Unit 1 · Worksheet").
- Replacing a story with a new zip removes the old pages. A replaced story file stays as a resource, named after its file.

## 🔒 No Download button on stories
Story files (the story itself and its resources) open view-only. The **Download** button no longer appears, not even for the publisher's team.

# What's new in Knowledge Gate 1.5.12

## 📱 Story apps: a CD made into an app stays one story
Some story CDs come as a desktop app (an Adobe AIR folder such as `The Tempest Fiction.app`, with a `META-INF` folder inside). Upload its zip with Story Library → **Upload many (zip)** and it becomes **one** story instead of dozens of pieces:
- **Your logo on the opening screen.** The app's own logo animation is replaced by an opening screen with your logo (from Settings → Branding), "Knowledge Gate presents", the story's cover and title, and a **Start reading** button. Without a logo the platform name is shown.
- **It opens on its first page**, and readers go through it page by page with **Back** and **Next**, or jump to a page from the list ("Page 8", "Page 8 · activity", "Workbook", "The end"). The arrow keys work too.
- **Pages in reading order.** Pages are ordered by number (p4_1, p4_2 … p8, then its activity 8 …). The opening comes first, then the workbook and the end.
- **Its own name and icon.** The title and the cover come from the app itself.
- **Made for the desktop, left out.** The app's own first screen (for example a barcode or activation check that needs the internet) is not used. Who may open the story is decided by the Story Library: schools, grades and classes, as for every story.
- Reading progress follows the pages a student reaches.
- Deleting the story also removes its stored files.

# What's new in Knowledge Gate 1.5.11

## 📦 Story zips: one story with its resources per zip, many zips at once
- **Choose many zips together.** Story Library → Upload many (zip) now takes any number of zip files (Ctrl+A in the file window). They are uploaded and imported one after the other, with one report at the end. A zip that fails is listed and the others still go in.
- **A zip with one story keeps all its files.** When a zip (or a folder) holds one story SWF, every other file in it becomes that story's resource, whatever its name: worksheets, audio, pictures, sub-folders. A picture called `cover` (or front, title, poster) becomes the cover.
- **Better titles.** A story SWF with a plain name (`story.swf`, `movie.swf`) takes the name of its folder, or of the zip.
- **Delete many stories at once.** Tick the box on story cards (it shows when you point at a card), or use **Select all**, then **Delete selected**. A confirmation lists the stories first. With **Drafts only** in the new status filter, clearing extra drafts from a zip imported twice takes two clicks.
- **Story zip helper for Windows.** In the upload window, download `make-story-zips.ps1` and run:
  `powershell -ExecutionPolicy Bypass -File "$HOME\Downloads\make-story-zips.ps1" -Source "E:\Readers\CD"`
  It looks through the CD folder and all folders inside it, copies every story zip and zips every loose story folder (leaving out CD player programs). Everything goes into one `story-zips` folder on the Desktop, ready to choose all at once. Running it again skips what is already there. Nothing in the CD folder is changed.

# What's new in Knowledge Gate 1.5.10

## 📦 Upload a whole story CD at once
Story Library → **Upload many (zip)** turns a zipped story CD (or any folder of SWF stories) into draft stories in one step.

- **Every story SWF becomes a story.** The CD's menu (a SWF that opens other SWFs) and small buttons or loaders are skipped, and the report says why.
- **Its files come with it.** Files with the same name next to a story (an MP3, a PDF worksheet) become its resources; a same-name picture becomes its cover.
- **Titles from file names.** `03_Duck_and_the_rain.swf` becomes "Duck and the rain"; the top folder name (for example "Readers CD 1") becomes a tag, so each CD stays together.
- **Exact titles, if you want them.** Put a `stories.csv` in the zip with the columns `file,title,language,level,summary,tags`. Then only the files listed there are imported.
- **Checked before anyone sees it.** Imported stories are drafts. Open each one, check the title and cover, then publish it and choose the schools and grades.
- If a story SWF loads other files from the CD (music, a second SWF), the report warns you so you can check that it plays.

**How to zip a CD on Windows:** copy only the stories (for example `robocopy E:\Readers\CD C:\stories-swf *.swf *.mp3 *.pdf *.jpg *.png /S`), then right-click the folder → Send to → Compressed (zipped) folder. Zips up to 2 GB upload in pieces and continue if the connection drops.

# What's new in Knowledge Gate 1.5.9

## 📚 Story library
Extra stories outside the curriculum, used like books but needing no subject and no book licences.
- **Publisher → Story Library**: make a story, upload the story itself (an MP4 video opens fastest; SWF, PDF or slides also work) and as many resources as you like: worksheets, audio, pictures, slides, a game from the Game library. Mark a resource **Teachers only** (for example a teacher's guide).
- **Who can use it**: all schools or chosen schools, and the grades each school may use it for. Then **Publish**.
- **School → Stories**: the school admin turns each story on for its grades, or only for some classes.
- **Teacher → Stories**: pick a class, **Show in class** on the board, or **Assign** it with a due date. The 👥 button shows who has watched it and who has finished.
- **Student → Stories**: a shelf with *To read*, *More stories* and *Finished*. The video remembers how far the child watched; the worksheet and other resources are under the story.

# What's new in Knowledge Gate 1.5.8

## ✏️ Edit the whole school agreement
**Admin → School agreement → Edit the text**: change any clause's heading and text, add new clauses, move them up or down, or remove them.
- Your company's details are already written in. The school's name, address and e-mail and the emirate are filled in for each school with `{{school}}`, `{{schoolAddress}}`, `{{schoolEmail}}` and `{{emirate}}`.
- Saving makes a new version, and every school's administrator is asked to accept it again. Signed copies of earlier versions stay exactly as they were signed.
- **Back to the standard text** brings back the standard UAE agreement at any time.

# What's new in Knowledge Gate 1.5.7

## 📜 School agreement under UAE law
Each school's administrator now reads and accepts a **School Service Agreement** before using the school area, so the company and the school both know the rules and the company is protected.
- **Written for the UAE and for this platform:** personal data (PDPL, Federal Decree-Law 45/2021), child protection (Wadeema's Law 3/2016), the cybercrime law (34/2021), copyright (38/2021), electronic signatures (46/2021), VAT, AI features, chat rules, fees, liability limit, ending the service and deleting data, and which emirate's law and courts apply.
- **Signing:** the school admin ticks four confirmations (read and accepted, authorised to sign, parents' consent for student data, will supervise students), types their name and job title, and presses **I accept**.
- **Kept as evidence:** the exact text, its SHA-256 fingerprint, the name, title, account, date and time and internet address are stored and can never be changed or deleted by the app. A **signed copy** can be printed or saved as PDF.
- **Super admin → School agreement:** choose the emirate and the courts (the emirate's courts, DIFC or ADGM), add your own terms, switch the requirement on or off, and see which schools have signed (with a CSV). A change to the text makes a new version that every school accepts again.
- Your company's legal name, trade licence number, address and e-mail are taken from **Company & Currency**. Demo schools never have to sign.
- ⚖️ The agreement is a template: have it checked by a lawyer licensed in the UAE before relying on it.

# What's new in Knowledge Gate 1.5.6

## 🖥️ Clearer model list for your own Ollama server
- In **Admin → AI → Own AI server (Ollama) → Download a new model**, models already on the server are no longer hidden: they show **✓ Installed** (and **in use** for the one the LMS uses).
- **gemma3:4b** is now the recommended model for a normal VPS without a graphics card (8–16 GB memory): good in many languages and its licence allows commercial use.
- Models whose licence does not allow commercial use (qwen2.5:3b, aya-expanse) now say so.

# What's new in Knowledge Gate 1.5.5

## 🖥️ Update your own Ollama AI from the LMS
If the AI runs on your own computer or server with Ollama, the super admin can now look after it from **Admin → AI → Own AI server (Ollama)**, without opening that computer:
- See the **Ollama version** and every **installed model** (size, which one the LMS uses, which one is loaded now).
- **Update** a model, or **Update all models**, to their newest version. Ollama only downloads the parts that changed; a model that is already the newest says so.
- **Download a new model** with a progress bar: type any name from ollama.com/library, or pick a suggested one (Qwen 2.5, Gemma 3, Llama, Aya, Mistral). You can leave the page; the download continues on the server, and it can be stopped.
- **Use this**: switch the LMS to another model in one click (it is tested first).
- **Delete** models you no longer need (the one in use is protected).
- When a **newer Ollama program** is out, the page says so and shows how to update it on that computer (Windows/Mac: *Restart to update*; Linux: one command). Your models stay.
- A warning appears when the LMS is set to a model that is not on the server.

# What's new in Knowledge Gate 1.5.4

## 💬 Chat and ✨ Assistant beside every page
Two round buttons now sit at the bottom corner of every page, for the principal, teachers, parents and students.

**Chat**: private messages inside the school.
- **Principal / school admin** can message everyone in the school.
- **Teachers** can message the principal, other teachers, the students of their classes and those students' parents.
- **Parents** can message the principal and their children's teachers.
- **Students** can message only their own teachers, and the teacher replies.
- Text or a **voice note**, unread counts on the button, and a notification when a new message comes.
- **Groups**: teachers and the principal can make a group (name, emoji, add or remove people, "Only I can write"). In a group only names are shown — no phone numbers or other details.
- **Block**: anyone can block a person so their messages stop. The school office cannot be blocked.
- **Report to the principal**: any chat can be reported. The principal's **Safety** tab lists every chat a student is in and every reported chat; the principal can read them but not write in them.

**Assistant**: type what you are looking for in your own words (English, Urdu, Hindi or Roman Urdu — "attendance kahan lagaun?") and it tells you which page to open, with a **Go** button. When the school's AI is switched on it answers with AI; otherwise it answers from the built-in page guide.

# What's new in Knowledge Gate 1.5.3

## 📅 One whole school year of demo data
The demo schools of the sales team and the super admin (Admin → My demo school) now have a year of history, so every report and chart has something to show:
- **Attendance on every school day of the past year.** Weekends and the winter, spring and summer holidays (added to the school calendar) are left out. Some children are away more often than others.
- **Homework every week** (English and Maths in turn), sent by most children and marked, with scores that get a little better through the year.
- **A test every month** in English and Maths, the **Term 1 exams** (English, Maths, Urdu) and a published **Term 1 result** (monthly tests 30%, term exam 60%, attendance 10%). Term 2 is in progress.
- **Games played all year**, reading and login days for the activity charts, and the year's events (first day, parent–teacher meetings, sports week, book fair, art exhibition, a zoo visit) on the calendar, the timeline and in the notices.
- The demo class's academic year now starts a year ago; its end date stays the same, so the demo keeps working until it expires.

It is added the next time the demo data is updated (My demo school → **Add the newest sample content**), and in every new demo school, once only. What people made themselves is not touched.

# What's new in Knowledge Gate 1.5.2

## 🎞️ PowerPoint slides look like PowerPoint
Tested with a real 95-slide French unit (.ppsx):
- **Pictures behind frames show again**: PowerPoint's *Set Transparent Color* (for example a frame picture with a see-through middle) now works, as do *Grayscale* and picture transparency.
- **Text is the right size**: some text was drawn far too small.
- **Spaces are kept**: answers lined up with spaces ("a. 10 ans      b. 11 ans …") stay apart, as in PowerPoint.
- **Picture styles**: tilted photos, round pictures, shadows and glows.
- **Tables use their real table style** (for example "Light Style 3", "Table Grid") instead of always blue.
- Boxes coloured by the theme get their soft theme colour instead of a strong one.
- **Opens much faster**: the first slide shows as soon as it is ready (about 1–2 seconds), and the other slides are prepared while the teacher starts. A big presentation also uses much less memory.

# What's new in Knowledge Gate 1.5.1

## ✨ PowerPoint effects now play
PowerPoint resources now play with their **animations and transitions**, like in PowerPoint's slide show:
- **Animations** come one click at a time: entrance effects (appear, fade, fly in, wipe, zoom, split, bounce, wheel …), emphasis (spin, grow, pulse, teeter …), exit effects and motion paths. Effects set to **With previous** or **After previous** start by themselves, with their delays.
- **Text that comes in line by line** (one bullet per click) works too.
- **Slide transitions** play when the next slide comes in: fade, push, wipe, cover, split, zoom, flip and more.
- Slides set to **advance automatically** after some seconds move on by themselves.
- **Videos and sounds** placed on a slide can be played with their play button.

Click, tap, press → or space for the next effect. A click while an effect is still running finishes it at once. ← goes back one effect.
Text in drawn shapes (circles, boxes, stars) is now centred, as in PowerPoint.

# What's new in Knowledge Gate 1.5.0

## 🎞️ PowerPoint files open as a presentation
A PowerPoint resource (**.pptx** or **.ppsx**) now opens like a real slide show, right inside the platform — just like a PDF does:
- **One slide at a time**, as big as the screen allows, on computers, tablets and phones.
- Go to the next slide with **▶ / ◀**, the **arrow keys**, **space** or **Page Up / Page Down**, a **tap** on the slide (tap the left part to go back) or a **swipe**. **Home / End** jump to the first or last slide.
- **⛶ Full screen** for the class board or projector (also the **F** key).
- **All slides** (the grid button) shows every slide small, so you can jump to any of them.

Slides now look much closer to PowerPoint: the slide design (background pictures, colours and decorations from the slide master and layout), theme fonts and colours, bullets and numbering, titles in their places, rounded and round shapes, arrows and lines, grouped shapes, cropped pictures, tables and right-to-left (Arabic) text.
Animations, sounds and videos inside slides are not played, and charts show a small "Chart" box.

**Older .ppt files** cannot be shown in a web browser: open the file in PowerPoint, choose **File → Save As → PowerPoint Presentation (.pptx)** and upload the new file.

# What's new in Knowledge Gate 1.4.99

## 📅 Book work: choose a day
In **Book work → By class**, open a class and choose the day the work was given:
- **All days**, **Today**, any date in the date box, or the **‹ ›** arrows for the day before or after.
- **Days with work** shows the days on which book tasks or homework were given, with how many (for example "Sun, Dec 13 · 1"). Click one to see only that work.
- For the chosen day you see every child and whether they sent each task (✅ 📥 ✔ 🔁), have not sent it yet (⏳) or missed the due date (❗).
- On "All days", each task shows the day it was given.

## 🎁 Sample data for every part of the LMS in the sales team's demo schools
**My demo accounts → ✨ Add the newest sample content** (and **Super admin → Demo data → Update all demo schools**) now also fills:
- **Homework** given on three different days (one past its due date, one due today, one given today), with children who sent it, marks, and children who have not sent it.
- **The school's own games** given to the class, with children's stars and **badges**.
- **The school calendar** (parent–teacher meeting, Spelling Bee final, Sports day, Science fair, a class picnic).
- A **progress checklist** (Language & literacy), marked for the class.
- The teacher's **question bank** (8 questions).
- **School mail** between the principal and the teachers.
- **Student groups** (Lions, Dolphins, Parrots).
- **Reading progress** and **bookmarks** in the book, and **Ask Owl** questions.
- **Reactions** on the school news, and the first **notifications**.

This extra sample data goes only into the demo schools of the sales team (and the super admin's own demo school). Real schools are never touched. As before, only what a demo school does not have yet is added.

# What's new in Knowledge Gate 1.4.98

## 📚 Book work by class
**Teacher → Book work** now opens on **🏫 By class**.
- Each class shows a card with the number of children and tasks, and a bar for how much work has been sent ("34 sent · 46 not yet").
- **Open a class** to see every child in a row and every task in a column: book tasks (tracing, drawing, reading aloud, puzzle, matching, memory games) and the class's homework. You can see at a glance who sent the work and who did not:
  - ✅ well done · 📥 new, not looked at yet · ✔ seen · 🔁 do it again, with the stars given;
  - homework: 📥 Sent or ✅ the score; ⏳ **Not yet**; ❗ **Missing** when the due date has passed.
- The **Done** column counts each child's work (for example 2/4), and each task shows how many children sent it (15/20).
- Filter by **book work only** or **homework only**, or tick **Only children with work missing**.
- Click any sent work to look or listen, give stars, answer "well done" or "do it again" and write a comment. Click homework to open its marking.
- The old list is still there under **🕒 Newest work**.
- School admins see all classes of the school.

## 🎁 The newest sample content in every demo school
- **My demo school** (sales team and super admin): the new button **✨ Add the newest sample content** fills your own demo school with what is new: trial licences for new books, a full class of 20 children with attendance, a subject teacher (Mr. Ali Raza, `teacher2`), the school's own grading scale, term exams with marks, seating plans, puzzle, matching and memory games with children's results in Book work, rewards, lesson plans and more.
  - Only what your school does not have yet is added. Nothing you made yourself is changed or removed. Pressing it twice adds nothing twice.
  - The 17 sample children have no sign-in of their own; your sign-ins stay the same.
- **Super admin → Demo data → Demo schools of the sales team** lists every sales person's demo school, with "Up to date" or "Needs update". **Update all** brings them all up to date in one go.
- After **Update demo data**, press **Update all demo schools** too.

# What's new in Knowledge Gate 1.4.97

## 🧩 Puzzle, matching and memory games on the book page
Teachers (and the publisher) can now turn part of a book page into a game: click **✏️ Add task**, drag a box on the page and choose one of the three new kinds.
- **🧩 Puzzle:** the part of the page inside the box becomes the picture. Children drag the pieces from a tray onto the board; a piece near its place snaps in, a wrong one shakes and goes back. Choose the **shape of the pieces** — squares, jigsaw, triangles, strips or round (slices of a circle) — and **how many pieces** (four sizes, from very easy to hard). You can show the picture faintly on the board as a help.
- **↔️ Matching:** write the right pairs (for example 🐄 Cow ↔ Calf). Children see both sides mixed up and draw a line from each card on the left to its answer on the right (or tap one, then the other). **Check** turns the lines green or red. Add extra wrong answers to make it harder.
- **🃏 Memory game:** cards lie face down; children turn two at a time to find the pairs. A pair can be two different cards (word and picture) or the same card twice.
- **Cards** can be words, an emoji (start the text with one for a big picture) or a **picture cut from the page** with ✂️. Cards can be read aloud.
- **Stars and results:** each game gives 1 to 3 stars. Children can **send the result to their teacher**; it appears in **Book work** (“Finished · 9 pieces · 1 min 14 s”, “5 of 6 right · 2 checks”, “All 6 pairs found in 9 moves”), where the teacher gives stars, stickers, “well done” or “do it again” and a comment. Games do not count as exam marks.
- Works with a mouse, a finger on a tablet or phone, and on small screens (the tray moves under the board).
- **Demo school:** the sample books now have a farm picture on page 4, with a ready-made jigsaw, a matching task (animals and their babies) and a memory game, plus some children's results in Book work. Use **Update demo data** to get them.

## Fixes
- **Esc** now closes the drawing, tracing, reading and game screens even when a button inside them has the focus.

# What's new in Knowledge Gate 1.4.96

## 🔄 Update demo data in one click
- **Super admin → Demo data → Update demo data** replaces the demo data with the newest sample content of this version, so the demo schools always show the latest features. It removes and reloads in one step: if anything goes wrong, nothing changes.
- **When a real school uses a demo item** (for example, a free or trial licence for a demo book), removing or updating no longer just stops. The page names the school and lets you tick **“Also remove the demo items from …”**. Only the demo licences, seats and books there are removed; the school, its users and its own data stay. This is noted in the activity log.
- Orders are money records: a real school’s order for a demo product is never removed this way. Cancel or delete that order first.

# What's new in Knowledge Gate 1.4.95

## 🏫 The demo school now shows everything
**Load demo data** (Super admin → Demo data) now fills Sunrise Grammar School (Demo) with the newest features too. If demo data is already loaded, remove it and load it again to get these.
- **A full class:** KG Rose has 20 children (with a week of attendance), so lists, marks sheets and seating look real.
- **Class teacher and a subject teacher:** Sample Teacher is the class teacher (English); **Mr. Ali Raza** teaches Maths (login `teacher2`, same password as `teacher1`).
- **The school’s own grading system:** “Sunrise grades (GPA)”, A+ to F with GPA points, set as the school default.
- **Term exams with marks:** a mid-term exam (out of 50), a final term exam (out of 100, one child absent) and a Maths term test (out of 40), entered as marks only and published — see them on the class marks sheet.
- **A published term result:** “Term 1 result (English)” = 30% mid-term + 60% final + 10% attendance, with grades, pass and position; students and parents see it. A draft “best of” formula shows writing your own formula.
- **Seating plans:** the class plan with all 20 children seated (students see “My seat”), and Mr. Ali Raza’s own “Maths group work” plan with four group tables.

# What's new in Knowledge Gate 1.4.94

## 🪑 Seating plans you draw yourself
New page **Seating plans** for teachers and school admins.
- **Draw your classroom:** the room is a rectangle; drag its corner (or type metres) to make it the size of your room.
- **Drag and drop:** desks for 1 to 4, long tables, square and round tables, the teacher’s desk, the board, door, window, cupboard, book shelf, plant and labels. Drag them in from the toolbox, move them, turn them with the round handle (or 90° / 45° buttons), resize them with the square handle, and choose how many seats a table has.
- **Seat the students:** drag a name onto a seat, or tap the name and then the seat (good on phones and tablets). Drag a seated student to another seat to swap, or back to the list to free the seat. **Fill A–Z** and **Mix** seat everyone at once.
- **Start from a ready-made layout:** rows of pairs, single desks (for tests), group tables, round tables, a U shape or an empty room, made for the number of students in the class. Every new plan starts from one, with the students already seated A to Z.
- **Undo and redo**, keyboard keys (arrows, R to turn, Delete, Ctrl+D to copy, Ctrl+S to save) and **Print** (one landscape page).
- **Saved in the teacher’s account:** each teacher keeps their own plans (for example one for the lab). The **class plan** (★) is the class’s seating; students see their seat in yellow under **My Stars → My seat**.
- The demo school has a sample plan to look at.

## 👩‍🏫 Class teacher
- The school admin chooses a **class teacher** for each class (Classes → the class → Class teacher). The class list shows who it is.
- The class teacher looks after the class, as the school admin does: enrols and removes students, chooses the class’s other teachers, sees every teacher’s seating plans of the class, can change them and chooses the class plan.
- Teachers see **Class teacher** on their class, and the class page shows the class’s students and teachers to manage.
- School admins see every class’s class teacher and class seating plan on **Seating plans**, and can open and change any of them.

# What's new in Knowledge Gate 1.4.93

## 📘 A guide for grading
The **Grading** page has a new first tab, **How it works**. It opens by itself the first time.
- **From marks to a grade:** a short picture of how marks become parts in %, a result and a grade.
- **Try a score:** move a slider and see which grade it gets in your school's grading system, and whether it passes.
- **Step by step:** how to make a grading system, and how to make, check and publish a result formula.
- **A worked example:** mid-term 36/50 and final 68/80 with 30% and 70%, worked out line by line.
- **Writing your own formula:** every sign and function (max, min, avg, best, cap, round …) with examples, and a box to try any formula with your own numbers. Nothing is saved there.
- **Ready-made formulas:** the better of two mid-terms, drop the lowest test, exams + homework + attendance, homework as a bonus and more. **Use it** opens a new result formula with the parts filled in.
- **Questions teachers ask:** absent students, missing marks, weights that do not add up to 100, who sees the results.
- **Take the tour** shows the page part by part.
- In the formula editor, **Formula help** opens the same help and practice box.

# What's new in Knowledge Gate 1.4.92

## 🧮 Your own grading system and result formulas
New page **Grading** (in the menu under Exams) for school admins and teachers.

**Grading systems**
- Make the school's own grading: each grade starts at a % (for example **A+ from 90%**, **A from 80%** … **F from 0%**), with a description (Excellent, Very good …), optional **points** (for example GPA 4.0) and a **pass mark**.
- Start from a ready-made one and change it: *A\* to E*, *A+ to F with GPA (4.0)*, *Distinction / Merit / Pass*, *9 to 1*, or *Stars* for the early years. "Try a score" shows which grade a % gets.
- The **school admin** makes grading systems for the whole school and chooses the **school default**. Exams, result sheets, assessment results and report cards then use it (until now they always used A\* – E).
- **Teachers** can make their own grading system and use it for their own exams and results.
- On an exam's **Results** tab you can choose another grading system for that exam. Grades now also show their description (for example **A · Very good**), on screen and to students and parents.

**Result formulas** — work out a term or final result from several parts
- Add parts: **exams** (one or several together), **homework, quizzes and tests** (marked work of the class) and **attendance**.
- Either give each part a **weight** (for example *mid-term 30%, final 70%*), or write **your own formula** with the parts' names, + − × ÷ and brackets, and **min, max, avg, sum, best, round, cap**. Examples: `max(mid1, mid2)*0.4 + final*0.6` · `best(2, t1, t2, t3)*0.5 + final*0.5` · `cap(exam + hw*0.1, 100)`.
- The results of the whole class update on screen as you type. A mistake is explained in plain words (for example *Unknown name "fnal"*).
- Choose whether an absent student gets 0, and whether a part with no marks counts as 0 or leaves the result "Incomplete".
- Each student gets a %, a grade (and points), pass or not, and a position. Print the result sheet or save it for Excel.
- **Publish** the results: students see them under **My results**, parents in the parent portal (they are told), and they appear on report cards.

# What's new in Knowledge Gate 1.4.91

## 📝 School exams: online, on paper, or both — with a marks sheet for the whole class
- **Two kinds of exam.** When you make a new exam, choose:
  - **Question paper in the app** — make the paper here, print it (with Version B and the answer key), and now also **give it online**.
  - **Marks only** — a school exam held on paper. Just give its total marks (for example 50 or 100) and enter the marks. The **Details** tab changes the title, term, date or total.
- **Marks sheet for the whole class** — new **Marks sheet** button on the Exams page. Choose the class and the term to see every student and every exam of that term on one sheet:
  - **Type the marks online** right there. Type **A** for absent; Enter goes to the next student. Changed boxes turn yellow, wrong ones red (for example more than the total), and **Save marks** saves them all at once.
  - **Marks sheet (PDF)** — a printable sheet with every student's name and a box for each exam, to write the marks by hand.
  - **Excel sheet** — the same sheet for Excel, with the names, logins and marks already entered. Fill it in and press **Upload Excel**: the marks appear on screen (yellow) to check before you save. Anything that cannot be used (a word instead of a number, a student not in the class) is listed with its row.
  - The same three buttons are on each exam's **Enter marks** tab, for one exam.
- **Give an exam online.** On an exam with a question paper, press **Give online**: the students of the class answer it in the app (with a time limit, a closing time and camera photos if you want). Choice, true/false and fill-the-gap answers are marked by the app; you mark written answers in the online test. Then press **Bring scores into marks**: each score becomes the exam's marks, scaled to the paper's total.
- **Students and parents see their results** as before: once you press **Publish results**, the marks show in the student's account (My progress → Exam results), in the parent portal and on report cards.

# What's new in Knowledge Gate 1.4.90

## 🎞️ Book guide presentations: real pages of the book, and PowerPoint download
- **Pictures of the inside pages.** The presentation now has **Inside the book** slides with pictures of the book's real pages, three to a slide, each with its unit and page number.
  - The pages are chosen for you: the start of the units spread through the student book (from the scope and sequence), plus a page from the workbook or homework book.
  - New box **Pages of the book in the presentation** in the Book guide: press **Show the pages** to see them, remove any page with ✕ (press + to put it back), or **add any page** by choosing the part and typing the page number.
  - The pictures are made in your browser from the book itself; nothing new is stored.
- **Download as PowerPoint (.pptx)** — new button next to Present and PDF / Print. It is a real PowerPoint file: every title, text and list is an **editable text box**, with the book cover, your logo and the page pictures. Open it in PowerPoint, Keynote or Google Slides, change anything and present it.
- **PDF / Print** and **Present** include the same page pictures.
- What the presentation contains: cover, about the book (author, grade, language, level), what is in the package, inside the book (page pictures), scope and sequence, unit highlights, standards and skills (from the book or suggested), key features, support for schools, an overview in the book's own language (for books not in English) and why schools choose it.

# What's new in Knowledge Gate 1.4.89

## 🌐 The book AI understands books in every language and subject
- **The book's language is found automatically**: from the subject or title (for example "Arabic", "French", "German"), otherwise from the book's own pages (Arabic and Urdu script, Hindi, and the common words of French, German, Spanish and English). The Book guide shows it next to the grade and subject, e.g. **🌐 French · Français**.
- **The AI reads the book in its own language** and, when it quotes the book, gives the English meaning too.
- **Standards that fit the subject and the language.** The AI compares the units and lessons with the right frameworks and says which units show it:
  - **English:** CEFR level, Cambridge English (Pre A1 Starters, Movers, Flyers), Common Core ELA, UK National Curriculum
  - **Arabic:** UAE Ministry of Education Arabic standards (Arabic A), ACTFL / CEFR-style levels for non-native speakers (Arabic B)
  - **French:** CECRL / CEFR level, DELF Prim / DELF Junior · **German:** GER / CEFR level, Fit in Deutsch, Goethe-Zertifikat
  - **Maths:** Common Core, Cambridge Primary Mathematics, UK National Curriculum, UAE MoE · **Science:** NGSS, Cambridge Primary Science, UK National Curriculum, UAE MoE
  - Social studies, Islamic education, computing and arts have their own frameworks too; IB PYP/MYP and 21st-century skills for any subject.
  - Standards printed in the book are marked **From the book**; the rest are the AI's analysis, marked **Suggested — please confirm**.
- **Level:** the AI also gives the level the book matches, e.g. *CEFR A1 · DELF Prim A1* or *Grade 3 · Common Core*. It shows in the introduction, the presentation/PDF and "About this book".

## 🇬🇧 + the book's language: English and its own language together
- For a book that is not in English (Arabic, French, German, Urdu…), **Write it with AI** in "About this book" writes it **in English and in the book's language**. Both can be edited before saving (Arabic and Urdu are written right-to-left).
- On the book's start screen, teachers, parents and children can **switch between English and the book's language** (e.g. 🌐 English | 🌐 العربية).
- You can change the book's language yourself in "About this book" if the AI picked the wrong one.
- **Make a complete introduction (AI)** for such a book also gives the tagline, overview and "why choose it" in the book's language, shown under the introduction and in the presentation.

## 📑 Contents pages in more languages
- When the AI finds units and lessons, it now also recognises French, German and Spanish contents pages and headings (Sommaire, Table des matières, Inhalt, Inhaltsverzeichnis, Índice; Chapitre, Kapitel, Unidad, Lección), as well as Arabic, Urdu and Hindi as before.

# What's new in Knowledge Gate 1.4.88

## 📖 "About this book" on the book's start screen
- When teachers, parents or children open a book, the start screen ("What would you like to open?") now shows **About this book** under the book buttons:
  - ✍️ **Author**
  - **Introduction**
  - 🌱 **What children will learn**: how a child improves by using the book
  - 🎯 **Standards used** and 🧩 **Skills**
  - 🗺️ **Scope and sequence**: every part's units and lessons (open and close each part)
- **Where to write it:** Book guide (AI) → choose the book → **About this book**. Super admins and editors can type it, or press **Write it with AI**: the AI reads the book's facts and its own pages (title pages, introduction, contents) and writes a draft. Check it, change anything, then **Save**.
  - The AI never guesses the author: it fills it in only when the name is printed in the book.
  - Standards the AI only *suggests* (not printed in the book) are listed in orange so you can confirm or remove them before saving.
- Two switches: **Show on the book's start screen**, and **Show the scope and sequence**. Nothing is shown until you save with the first switch on.
- The sales team can read it in the Book guide but cannot change it.

## 📑 Units and lessons read much more carefully by the AI
- **Before:** the AI looked only at the first line or two of each page, in one quick call, and skipped the book's own contents page. Units and lessons were often missed, mixed up or on the wrong page.
- **Now it reads step by step** (a long book can take a few minutes, and you can watch the progress: “Reading the contents page”, “Reading pages 26–50 of 180”, “Putting the units and lessons together”):
  1. **The book's contents page** is found and read whole: every unit and every lesson in order, with their printed titles.
  2. **Every page is read**, 25 pages at a time, with much more of each page, to see where each unit and lesson really begins. Running headers, exercises and activities are not counted as new lessons.
  3. **Both are put together.** Printed page numbers (page “1” is often page 3 or 5 of the PDF) are turned into the real pages of the file automatically.
- **Replace contents with these:** if a part already has wrong units and lessons, one button now makes them exactly the ones found. They are changed in order, so homework, lesson plans and games linked to a lesson stay linked. Left-over old ones are removed, except those with teaching files attached. **Add only the missing ones** still works as before.
- The AI works without keeping the book part locked, so you can carry on editing while it reads.
- **Book guide:** the scope and sequence now shows where to fix the units when they are not right.

# What's new in Knowledge Gate 1.4.87

## 📚 Book guide (AI) for the sales team
- A new **Book guide (AI)** page for sales people, editors and the super admin. Choose any book and see everything in it at once:
  - **What is in the package:** student book, homework book, workbook, teacher guide, flashcards, danglers, posters, CD units, mobile app — with pages, units and lessons for each.
  - Teaching resources, learning games and the products / bundles it is sold in (with prices).
  - The full **scope and sequence**: every unit and its lessons.
- **Ask anything about this book:** "Who is the author?", "Which standards does it follow?", "Explain the danglers and the CD", "Write a message to a principal"… The AI answers only from the book and its package — if something (like the author) is not printed in the book, it says so instead of making it up.
- **Make a complete introduction:** one click and the AI reads the book's title pages, introductions and contents and writes a full introduction: overview, author and series, who it is for, teaching approach, standards (marked **From the book** or **Suggested — please confirm**), skills, key features, unit highlights, teacher support, assessment, digital learning and why schools choose it. It is saved, so it opens at once next time.
- **Present** it full screen as slides (arrow keys or swipe), or **PDF / Print** it as landscape slides to send to schools. Without AI, the slides are made from the book facts alone.

## 👥 Team: Delete and Log in as
- **Delete** a team member (Super admin → Team). Schools, orders and books they added stay; their own demo school is suspended, not erased. You cannot delete yourself or the last super admin.
- **Log in as** a sales person or editor, to see exactly what they see. A bar at the top takes you back to your own account. Other super admins' accounts cannot be opened.

# What's new in Knowledge Gate 1.4.86

## ✏️ Edit team members (Super admin → Team)
- Each team member now has an **Edit** button: change their **name, username, email and role** (Sales, Editor or Super admin).
- When the role changes, they are signed out once and sign in again with the new role.
- Safe by design: a username already in use is refused, you cannot take away your own super admin role, and there is always at least one super admin.

## 🔒 Fixed: signing people out
- **New password** and **Suspend** (on the Team page and for school accounts) now really end that person's open sign-ins on every device. Before, an old sign-in could keep working until it timed out.

# What's new in Knowledge Gate 1.4.85

## 🛠️ Fixed: Flash (SWF) books and CDs said "This file could not be played."
- After **⚡ Optimise now** had run, every SWF part (CDs, Flash flipbooks) showed *"This file could not be played."* Optimise had removed the Flash player's ready-made compressed copies as if they were leftovers.
- Optimise now leaves the player's files alone, and if they are ever missing the player is sent anyway and the copies are made again. Installing this update fixes it straight away.

## 🚀 Pages load faster
- **Small covers:** book lists now load a small cover picture (WebP) sized for the screen instead of the full uploaded picture. The Books page downloads far less.
- **Covers kept by the browser:** a cover is downloaded once and kept until the book's cover is changed, so going back to a page is instant.
- **Compressed data:** the lists and details the pages load from the server are now sent compressed, so they arrive quicker on slow connections.

# What's new in Knowledge Gate 1.4.84

## ⚡ Optimise website (Super admin → Updates)
- A new **Optimise website** card with one big **⚡ Optimise now** button. It makes the whole site lighter and quicker:
  - **Leftover files removed:** pieces of uploads that never finished and half-made temporary files.
  - **Database tidied:** sign-ins that ended, notifications read more than 90 days ago and messages sent more than 30 days ago are cleared, and the database statistics are refreshed so lists and searches stay quick.
  - **Older files made smaller:** PDFs, photos and videos uploaded before compression was turned on are compressed now, the biggest first, one at a time so the site stays quick. The original is kept when that does not save at least 10%.
- A **Health check** shows what can still be improved, the database size, the total size of uploaded files and the **biggest files**.
- A progress bar shows how far it has got; you can leave the page or press **Stop**. When it finishes, it shows how much space was saved.
- Your books, users and work are never deleted.

# What's new in Knowledge Gate 1.4.83

## 🎯 Book start screen: part tiles always centred
- The tiles under the big banner are now **always in the middle**, however many parts a book has (2, 3, 4 or more). A last row that is not full is centred too.

# What's new in Knowledge Gate 1.4.82

## 🌈 Book start screen: big gradient banner and a row of clay tiles
- The book you are reading is now a **big, colourful gradient banner** at the top: **"Keep going!"**, a progress bar that fills up, **"You're on page N · X% done"** and a big **▶ Continue reading** button. A new book shows **"Start here!"** and **▶ Open the book**.
- All the other parts (Workbook, Teacher Guide, CD, Flashcards, Mobile App…) sit in a **row of shiny gradient clay tiles** below it.
- Gentle animation: the tiles rise in one after another, the pictures float softly, and a tile tilts in 3D when you point at it. People who turn off animation on their device see it still.
- Works on computers, tablets and phones.

# What's new in Knowledge Gate 1.4.81

## 🎨 Book start screen: bold colours on paint splashes
- The part buttons on **"What would you like to open?"** are now in **bold, bright colours** (blue, green, red, orange, purple, teal…) with white writing, and each one sits on a soft **paint splash** of its own colour.
- The pictures still pop out over the top of each button, and the main part is still big with **▶ Continue · page N** or **▶ Open the book**.

# What's new in Knowledge Gate 1.4.80

## 📚 Book start screen: soft clay buttons with pop-out pictures
- The part buttons on **"What would you like to open?"** are now soft, puffy "clay" buttons in light colours, and each part's picture **pops out over the top** of its button (it lifts a little when you point at it).
- The main part is still big, with **▶ Continue · page N**, how much is done and a progress bar — or **▶ Open the book** for a new book.
- Works the same on computers, tablets and phones; students keep their warm background.

# What's new in Knowledge Gate 1.4.79

## 📚 New book start screen: the main book big, everything centred
- The book name and **"What would you like to open?"** are now in the middle of the screen, and the **Contents list is folded** on this screen (☰ still opens it). It opens again by itself when you open a part on a big screen.
- The **main part is shown big**: the part you used last, with **▶ Continue · page N** and a bar showing how much is read — or the **Student Book** with **▶ Open the book** if nothing is started yet.
- The other parts (Teacher Guide, Workbook, CD, App…) sit beside it; a book with many parts shows the rest in neat rows below. On tablets and phones the main book is on top, full width, and the rest two by two.
- Students keep their bright colours and still see only their own parts.

# What's new in Knowledge Gate 1.4.78

## 📚 Every book opens on "What would you like to open?"
- Opening any book now shows a big button for **every part**: Student Book, Teacher Guide, Workbook, Flashcards, Danglers, CD, App… Click one to open it. A part already started shows how far you got (e.g. **Continue · 40%**).
- **Back** (the ← arrow or the browser's Back) inside a part returns to these buttons; Back on the buttons leaves the book as before.
- **▦ All parts** at the top of the Contents list does the same.
- A link to a part (e.g. homework "read page 12") still opens that part straight away.

# What's new in Knowledge Gate 1.4.77

## 📚 Opening a book: choose the part you want
- A book with no readable book uploaded yet (no PDF or flipbook), only a **CD**, an app or resources, no longer jumps straight into the CD — even when the CD is its only part. It opens on **"What would you like to open?"** with a big button for every part (Student Book, Workbook, CD, App…), and the contents list stays at the side.
- A book with a readable Student Book (PDF or flipbook) still opens on it, as before.
- **▦ All parts** at the top of the contents list brings back the part buttons at any time.

# What's new in Knowledge Gate 1.4.76

## 💿 CD units: Unit 1, Unit 2… with their lessons
- In a **CD** part you can now put the uploaded lessons in **units**. Students open the CD and first see big tiles — **Unit 1, Unit 2, Unit 3…** Clicking a unit shows **its lessons**; clicking a lesson plays it.
- While a lesson plays, the bar under the player shows only that unit's lessons, and **☰ Units** goes back to all the units.
- **Uploading puts lessons in their units by themselves:**
  - **Add several at once…** — files named like **U1-1, U1-2, U2-1**, **U1 L2** or **Unit1_Lesson3** go into Unit 1, Unit 2… as Lesson 1, Lesson 2…
  - **📁 Add a whole folder (U1, U2…)** — choose the CD folder that has one folder per unit (U1, U2… or Unit 1, Unit 2…); every folder becomes a unit with its files as lessons.
  - **Add unit** — type the unit (e.g. *Unit 1*) and the lesson name, then choose the file.
- In the list, lessons are shown under their unit (📁 Unit 1 …). Change a lesson's unit in its **Unit…** box, or tick several lessons and use **📁 Put in unit…** / **Take out of unit**.
- A CD without units works as before.

# What's new in Knowledge Gate 1.4.75

## ✅ Only the super admin confirms orders
- The sales team still **creates orders** (and can change or cancel them while they are drafts), but **cannot confirm them**. On the order page they see **“⏳ Waiting for the super admin to confirm this order.”**
- When a salesperson creates an order, the super admin gets a 🔔 notification — **“Order … waiting for your confirmation”** — that opens the order. Check it and click **Confirm order**.
- Once an order is confirmed, only the super admin can cancel it. Issuing licences stays with the super admin, as before.
- In **Orders**, the status filter **draft — waiting for confirmation** lists every order still to be confirmed.

# What's new in Knowledge Gate 1.4.74

## 🤝 Sales team: demo schools only — and “make it a customer” requests
- The sales team now only makes **demo schools**. **Register school** and the website **School registrations** box are shown to the super admin only; registering a real customer school is the super admin's job.
- When a demo goes well, the salesperson opens the demo school and clicks **Ask super admin to make it a customer** (with an optional message, e.g. number of students or books wanted).
- The demo school can ask too: its school admin sees **Become a customer** on their dashboard, next to the “demo school” note.
- The super admin gets a 🔔 notification, and the request shows at the top of **Schools** under **🤝 Demo schools asking to become customers** — with who asked, when, and their message. **Approve as customer** or **Decline** right there (or on the school's page).
- Approving keeps the school code, logins and everything the school did. As before, the approved school is then closed to the sales team until the super admin lets them open it.
- In the sales team's list, a demo they asked about shows **customer requested**.

# What's new in Knowledge Gate 1.4.73

## 🔒 Approved schools are closed to the sales team
- When the super admin **approves a demo as a customer** (**Approve as customer** on the school's page — it was called *Convert to customer*), the sales team still sees the school in their list, marked **✓ approved**, so they know the school is approved.
- But they **cannot open the school's page or its data** any more (books, licences, orders) — they are told to ask the super admin for permission.
- The super admin gives permission with **Let sales team open it** on the school's page, and takes it back any time with **Close to sales team**. Closing works the moment it is clicked.
- The super admin can close any school to the sales team this way, not only approved demos. In the Schools list the super admin sees **🔒 closed to sales** next to those schools.

# What's new in Knowledge Gate 1.4.72

## 🏫 Demo school registration for the sales team — 5 days
- **Schools → ✨ Demo school** now opens a full **registration form**, like the one on the website: school name, city, phone, address, school email and curriculum, and the **school admin** who will try the demo (name, email, mobile, their own **login ID and password**).
- **Choose the books** the school may use — find a book or grade, tick the books (or bundles), or **Choose all shown**. The demo school sees only those books.
- Both the **sales team** and the **super admin** can make a demo school.
- A demo works for **5 days** only. After that the school is switched off automatically and nobody there can use it.
- When someone from an ended demo signs in, they see: **“Your demo has expired. Please send your enquiry again to our sales team or by email to …”** (the email from *Company profile*).
- Only the **super admin** can give a demo more time (**+5 days** on the school's page); the trial books keep working for the extra days. **Convert to customer** works as before.
- A demo teacher and two demo students are still added, so the whole platform can be tried.

# What's new in Knowledge Gate 1.4.71

## ✂️ Die line now fits the back of the dangler too
- The back of a dangler was cut in the wrong place — the die line was moved to the other side of the page. Back pages (2, 4, 6…) now use **the same place as the front**, so the cut fits.
- If a back page has its shape somewhere else, open **✂️ Die line**, choose **Back pages** and drag the die line onto the back shape — front and back each keep their own place. **Same place as the front** puts it back.
- **👁 See the cut** works on back pages too, so you can check both sides before saving.
- “Turn the die line over (mirror image)” only flips the outline itself now (for shapes that are not the same left and right); switch it off if your back shape is not mirrored.

# What's new in Knowledge Gate 1.4.70

## ✂️ Die lines for danglers — the exact cut shape
- When you choose **🎐 Show as a dangler** on upload, you are now asked: **“Do you have the die line (the cutting outline)?”**
  - **Yes** — after the PDF is uploaded, the die-line window opens. Upload the die line (**PDF, SVG, PNG or JPG**), **drag it onto the shape** and pull the corners until it sits on the cut line (arrow keys move it a little). **👁 See the cut** shows the dangler exactly as it will be cut. Save — every dangler is cut on that line.
  - **No** — the shape is taken from the page itself, as before.
- A die-line PDF made on the same page size as the artwork is placed in the right spot automatically.
- Back pages (2, 4, 6…) use the die line turned over, as in print (you can switch this off).
- Add, change or remove the die line any time with the **✂️ Die line** button next to *Readers see it as* (Dangler and Cards).

## 🎐 Danglers: how many on screen, blown by the mouse, held by hand
- **4 danglers** hang on the screen at first. Teachers change it with **On screen** at the top (1 to 8). Phones show up to 2, tablets up to 4.
- **Move the mouse across a dangler** and it swings and turns a little, as if you blew on it, then settles down.
- **Click and hold** a dangler (or hold it with a finger) and it **stops moving** — like catching it in your hand. Let go and it swings again. A quick tap still gives it a push.
- The dangler look is now **only for Dangler parts**. Card parts offer card stack, slideshow, collage, carousel, hide & guess, spotlight and memory game — without danglers.

## 📌 Replacing a PDF keeps the elements on the pages
- **Replace PDF** now changes **only the pages**: videos, audio, links, games, go-to-page buttons and other elements stay exactly where they were.
- This works for **published books too** — no need to make a new edition just to fix the PDF. After replacing you see how many elements were kept.
- When you do make a new edition by copying the old one, the page elements (and the die line) are now copied with it.

## ⚡ Pages appear faster
- The flipbook now fetches and prepares the **next pages while you read** the current one, so turning a page no longer waits for a download.
- Books keep loading in the background after the first page shows (very big files, over 120 MB, still load page by page).
- Uploaded PDFs are made lighter on the server: pictures inside are now kept at **150 dpi** (was 200) — still sharp on screens, smaller to download. Text stays real, sharp text.

# What's new in Knowledge Gate 1.4.69

## 🎐 Danglers that swing in the air
- New choice when you upload a PDF: **🎐 Show as a dangler** — and the same choice under **Readers see it as** (📖 Flipbook · 🃏 Cards · 🎐 Dangler · 📄 PDF pages). With Dangler, readers see **only** the dangler look.
- Every page hangs from a hook on a thin string through a metal eyelet and moves like a real dangler: it **sways** like a pendulum, slowly **twists round** to show its back, and its shadow moves on the floor. **Tap a dangler to give it a push** — it spins and swings harder, then settles down.
- One dangler on phones, two on tablets, three on big screens.

## ✂️ Cards and danglers keep the shape from the PDF
- When a page is a shape on plain white paper (a round dangler, a star, a die-cut flash card), the white paper around it is cut away, so the card shows **exactly the shape printed in the PDF**, with a soft shadow that follows the shape.
- Pages that fill the paper (photos, coloured cards) and text pages stay as they are.

## 🃏 Flash card backs show the next page
- The back of a flash card is now **the next page of the PDF** (page 1 on the front → page 2 on the back), never text read out from the card. Swipe on and the next card is page 3 with page 4 on its back.
- Teachers can still choose “The same page” for the back in the card stack, and danglers have the same choice.

# What's new in Knowledge Gate 1.4.68

## 🔊 Page-turn sound plays together with the turn
- The flipbook's page sound used to come **after** the page had turned, sometimes 1–2 seconds late. It now starts **the moment the page starts turning** — with the arrows, a click, a swipe or by pulling a corner — and also in the top-flip (calendar) book.
- Your own page-turn sound file is loaded once when the book opens, so it no longer waits for the file every time.

## 📏 Upload limits for teachers, students and parents
- **Photos: up to 2 MB** · **Videos: up to 10 MB** · **PDF files: up to 10 MB** · **Voice and reading recordings: up to 10 MB** · **Other files: up to 2 MB**.
- Photos taken with a phone are made smaller automatically before they are sent, so they fit; a file that is still too big gets a clear message, e.g. “Photos can be up to 2 MB — this one is 3.4 MB.”
- Publisher staff uploading books, covers and media keep their own, larger limits. A host can change these numbers with the settings UPLOAD_MAX_IMAGE_MB, UPLOAD_MAX_VIDEO_MB, UPLOAD_MAX_PDF_MB, UPLOAD_MAX_AUDIO_MB and UPLOAD_MAX_OTHER_MB.

# What's new in Knowledge Gate 1.4.67

## 📌 Master elements: one element on every page
- In **✏️ Add videos & elements**, every element (Go to page, link, video, audio, picture, note, game) has a new tick: **📌 Master element: show on every page**. It then appears in the same place on every page of that part — for example a **“Contents”** or **“Back to start”** button. Change or delete it once and it changes everywhere. In edit mode it is marked **📌 every page**.
- Drawing, tracing and read-aloud areas stay on their own page (students' work belongs to that page).

## ↪️ “Go to page” is a button straight away
- A new **Go to page** element is shown as a **button** from the start, with a **Button name** field — write what it should say (Contents, Next lesson, Back to start…). Untick it to use a plain tappable area instead.

## 🗓 Realistic calendar rings
- The **top flip** flipbook now has metal spiral rings (pairs of shiny wire loops through punched holes), like a real wall calendar.

# What's new in Knowledge Gate 1.4.66

## 📚 Book packages: more books per page, filters remembered
- Choose **12, 24, 48 or 96 books per page** next to the filters.
- Your search, curriculum, grade, subject, status, page and page size are **remembered** — open a book, come back, and the list is exactly where you left it (also after signing in again on the same computer). **Reset filters** clears them.

## ☑️ Tick several books and act on all of them at once
- Every book card has a **tick box**; **Tick all on this page** ticks the whole page. Ticks stay while you move between pages.
- A bar at the bottom shows how many are ticked, with:
  - **Publish** — publishes each ticked book's newest draft edition. Books that cannot be published (no parts yet, archived, already published) are listed with the reason.
  - **Make a bundle** — one product with all the ticked published books: give it a name, code and (optionally) a price. It opens on the products page as a draft so you can check it and put it on sale.
  - **Archive** / **Restore** — for all ticked books together.

## ◀ ▶ Previous book / Next book
- An opened book now has **◀ Previous book** and **Next book ▶** at the top, next to **← Book packages**, with “5 of 38”. They follow the Book packages list exactly as you left it (same filters, same order). Keyboard: **Alt + ←** / **Alt + →**.

## ⬆️ Top flip for flipbooks
- **Reading direction** has a new choice, **⬆️ Top flip (like a calendar)** — also asked when you upload a PDF as a flipbook. Each page is held at its top edge and flips **upwards** to show the next page; going back, it comes down again. Swipe up/down (or left/right), use the ⬆ ⬇ buttons, or the arrow keys.

## ↪️ “Go to page” element
- In **✏️ Add videos & elements**, the new **↪️ Go to page** element: draw an area (for example along the bottom of the page), type the page number, and readers who tap it are taken to that page. It can also be shown as a button (“➜ Go to page 12”, or your own text such as “Back to contents”). The number is the page number printed in the book.

# What's new in Knowledge Gate 1.4.65

## 🐢➡️ Many books uploaded together no longer overload the server
- After a PDF is uploaded, the server makes it smaller and reads its text (for search, the AI and the index). With many books at once these jobs used to run **all at the same time**, which could freeze or restart a small server.
- Now they run **one book at a time** — each starts when the one before it has finished. **Waiting for files** shows “Preparing uploaded books one at a time: 1 now, 7 waiting”, and you can keep working.
- On the same page, a file picked while another is still uploading **waits its turn** (“⏳ waiting — one file at a time”).

## 📘 Every book is a product automatically
- When a book is **published**, it appears in **Products & bundles** as a product of its own (marked **📘 Book**), **on sale** right away. Books published before this update were added too; products you had already made for one book are used instead of making a second one.
- **On sale** tick: untick a product to **unpublish** it — it is no longer offered in new orders (schools that already bought it keep their licences). Tick it again to put it back on sale.
- **Bundles** are made as before with **New product → Grade bundle**.
- Publishing a **new edition** of a book moves its product to the new edition (a new version with the same price).
- A book whose product was never ordered can still be deleted; its product goes with it.

## 🗄 Archived books are hidden
- **Book packages** shows draft and published books only. A line “🗄 3 archived books hidden — show” (or Status → **Archived**) opens the archived ones.
- In **Products & bundles**, products of archived books are hidden too; tick **Show archived books** to see them. Restoring a book brings its product back.

## 🔗 Clear message when a download link does not work
- **Super admin → Updates → “download it from a link”**: when the server cannot get the file, it used to say only **“fetch failed”**. It now says why — the address was not found, the connection was refused or timed out (some hostings block outgoing connections), or the link's certificate is not valid — and reminds you that you can **upload the .zip file instead**.
- The same clear message is used when adding video compression (ffmpeg) with one click.

# What's new in Knowledge Gate 1.4.64

## 📘 Book covers from a photo or a PDF, with cropping
- In **Book packages**, click the cover to upload it. You can now choose a **photo (JPG, PNG, WebP) or a PDF**, up to **10 MB**.
- **PDF:** the PDF opens in a window — choose the **cover page** (◀ ▶ or type the page number).
- **Crop:** drag the box and its corners to keep only the cover. Shapes: **Free**, **📘 Book 3:4** or **⬜ Square**; **Whole picture** resets the box.
- Press **Use as cover**. The cover is **made small automatically** (at most 1200 px, a sharp JPEG) — a 10 MB photo usually becomes 20–200 KB, so book lists open quickly. The message shows the final size.

# What's new in Knowledge Gate 1.4.63

## 🔢 Intro pages without page numbers
- Many PDFs start with a cover, title page or contents that are not numbered — the book's **page 1 is really PDF page 5 or 6**.
- After you **upload a PDF**, a window now asks **“Which page is page 1 of the book?”**. Tap that page in the thumbnails (or type its number) and press Save. You can change it any time with **Choose page 1…** under “Page numbers” in the part's card.
- In the reader, the pages before it show as **Intro** with no number. From page 1 onwards the page box shows the **book's own page numbers** (for example “2 / 24”), so typing 12 opens the printed page 12. Bookmarks use the same numbers.

# What's new in Knowledge Gate 1.4.62

## 💿 CDs open much faster, with a loading animation
- The Flash player inside the CD (14 MB) was downloaded **again every time** a CD or unit was opened. Now it is sent **compressed (about 4 MB)** and the browser **keeps it**: after the first time it opens straight from the device.
- The CD's own files (Home, A, B …) are also kept by the browser for some hours, so going back to a unit is quick.
- While a CD loads, children see a colourful **spinning disc with a loading bar and the percentage** (“Loading… 45%”), instead of an empty screen.

# What's new in Knowledge Gate 1.4.61

## 💿 Move several CD units together
- In **CD units** (and flipbook units) of the book builder, every unit now has a **tick box**. Tick 3, 4 or more units — **Shift-click** ticks a whole range — then use **↑ Up**, **↓ Down**, **⤒ To top** or **⤓ To bottom** in the purple bar: the ticked units move together and keep their own order.
- **Tick all** is the box at the start of the bar; **Clear** unticks them. The single ↑ ↓ buttons on each unit still work. The new order is saved at once.

# What's new in Knowledge Gate 1.4.60

## 👩‍🏫 Teacher tasks: five simple choices
- When a teacher adds a task on a book page (**✏️ Add task**), the choices are now only: **🎤 Read aloud**, **🔊 Audio / read aloud**, **🖍️ Drawing area**, **✍️ Tracing** and **💬 Note or meaning**.
- Games, videos, links and pictures stay with the publisher.

# What's new in Knowledge Gate 1.4.59

## 📚 All books for your team
- New page **All books** in the publisher area, for the **super admin, editors and the sales team**. It shows every book with its cover, curriculum, grade, subject, parts and number of resources, with search and grade / subject filters.
- **Open book** opens it just as a teacher sees it: every part, units and lessons, teacher guides and all resources, CDs and apps. **👁 Student view** shows what students see. Editors also get **Edit**.
- Sales can look at everything but cannot change books.

## 💿 Whole CD package with buttons under the player
- Upload the **whole CD folder as one .zip** (for example Home.swf, abc_home.swf, A.swf … Z.swf, End.swf) on the CD part. It opens on **Home**, and **every file gets its own button under the player**: 🏠 Home, Abc home, A, B, C … Z, 🏁 End. Tap a letter to play it; ◀ ▶ go to the file before or after.
- Works also for CDs whose files do not link to each other: the buttons take children everywhere. The 🏠 button on each file still goes back home.

# What's new in Knowledge Gate 1.4.58

## 👩‍🏫 Teachers add their own tasks on book pages
- In the book reader, teachers now have **✏️ Add task**. Drag a box around part of the page, choose **which of your classes / sections** it is for (one, several or all of them), then choose what children do there: **🎤 Read aloud**, **🖍️ Colour / drawing area**, **✍️ Tracing**, **🎮 Game** (the book's games or your school's own games, e.g. a matching game), **🔊 Listen**, **💬 Note**, **🎬 Video link** or **🔗 Link**.
- **Only the students of the classes you choose see it.** Other classes, other teachers, other schools and the publisher never see it, and nobody else can change or delete it.
- Students get a notification (“🎤 Read aloud — page 6 of …”) that opens the right page. On the page the task shows a small **👩‍🏫 Teacher** label. What they send (reading, colouring, tracing) arrives in **Teacher → Book work** as before.
- The publisher's elements stay on the page for everyone; teachers see them but cannot change them. Change the classes of your task at any time; a class you take off no longer sees it.

# What's new in Knowledge Gate 1.4.57

## 💿 Whole CD packages (home page + everything it opens)
- Zip the **whole CD folder** and upload it on the CD part. It opens on the CD's **home / menu page** (a file called menu, home, index, main, start…), and **clicking A on the home page opens the A file, B opens B** — just like the CD on a computer.
- Works with the usual ways CD menus open files: links to another .swf, files in sub-folders, names in other capital letters, and menus that start **.exe** files (the .swf of the same name is opened instead — keep the .swf files in the zip).
- Every opened file shows a small **🏠 Home** button (back to the home page) and **◀ Back**.
- Opened on the wrong file? On the book page choose **💿 Opens on → the home file**.

# What's new in Knowledge Gate 1.4.56

## 💿 CD player: unit buttons under the player
- When a CD (SWF files) has several units, **every unit is a big coloured button under the player**, named after its file: upload **ABCD.swf** and the button says **ABCD**. Tap a button to play that unit; **◀ ▶** go to the unit before or after. Many units scroll sideways in one row.
- The player and the buttons always fill the screen — no scrolling up or down. A CD opens with the contents list folded away, so the player is as big as possible (☰ brings the list back).
- New units are named after their files automatically (you can still type your own name). Units uploaded earlier with an automatic name such as “Unit 3” now show their file's name on the button too.

# What's new in Knowledge Gate 1.4.55

## 🃏 Cards view for flashcards, danglers and posters
- When you upload a PDF there is a third choice next to **Flipbook** and **PDF**: **🃏 Show as cards**. Every page becomes one card. You can also switch an existing part on its book page (**Readers see it as: Flipbook · Cards · PDF pages**).
- **Waiting for files**: tick **“Flashcards, danglers, teacher cards and posters as cards”** and those parts are made as cards automatically when you drop many PDFs.
- In the reader, teachers and students switch the look at any time:
  - **🃏 Card stack**: swipe the top card away; tap a card to turn it over (the back shows the words on it, or the next page when pages are front & back pairs).
  - **▶️ Slideshow**: plays by itself every 2–12 seconds, with **Fade, Slide, Slow zoom, 3D turn or Drop in**.
  - **🖼️ Collage**: all cards pinned on a wall like photos; tap one to bring it to the middle, or **🎲 Pick one** at random.
  - **🎠 Carousel**: the cards stand in a 3D ring; drag to spin, or let it **turn by itself**.
  - **🎐 Hanging**: danglers hang from a rope and swing gently; tap one to make it swing and grow.
  - **🧩 Hide & guess**: the card is under coloured tiles; tap them away and guess the picture.
  - **🔦 Spotlight**: a dark card with a torch; move it to show one part at a time.
  - **🧠 Memory game**: find the matching pairs of cards.
- **🔀 Mix** shuffles the cards, **🔊 Say it** reads each card aloud with the natural voice. Danglers open as **Hanging**, posters as **Slideshow**, other cards as **Card stack**; each device remembers the last look.
- Cards stay view-only like every book, and work on phone, tablet and smart board.

# What's new in Knowledge Gate 1.4.54

## 📚 Bulk books from Excel (Book Packages → Bulk books from Excel)
- **Download template** — an Excel file with a **Books** sheet, a **Units and lessons** sheet and a **Help** sheet. Your own grades are already in the examples.
- **Books sheet**: one row per book — Book name, Curriculum, Grade, Subject, Edition, Year, Cover colour, how many **Student Book parts**, and **Yes** under each part the book has (Homework Book, Workbook, Teacher Guide, Flashcards, Teacher Cards, Danglers, Posters, CD, Mobile App, Other).
- **Units and lessons sheet** (optional): Book, Part (e.g. “Student Book Part 1”, “SB1”, “Workbook”), Unit, Lesson, pages. An empty cell means “same as the row above”, so a unit is typed only once.
- **Upload and check**: nothing is saved until you press **Create**. Problems are shown row by row (for example a grade name that does not exist); new grades (when the curriculum is filled in) and new subjects are added for you.
- Upload the **same file again later** to add new books or parts — books that already exist are kept and only what is missing is added.
- The books are made as **drafts**, without files.

## ⏳ Waiting for files (Book Packages → Waiting for files)
- A list of **every book part that has no file yet**, grouped by book, with a search. Upload each part's PDF with one button.
- **Drop many PDFs at once**: each file goes to the right book and part **by its name** — e.g. `English Explorers - Student Book Part 1.pdf`, `english_explorers_SB2.pdf`, `Maths Adventures WB.pdf`. Check or change every match, then **Upload all**. Choose whether new PDFs show as a **Flipbook** or as **PDF pages**.
- A part leaves the list as soon as it has its file.

# What's new in Knowledge Gate 1.4.53

## 🎨 Your sign-in page shows straight away
- The sign-in page no longer shows the standard page (with the default writing) for a moment before your own design. It now waits for **your design** and shows it directly — the computer design on computers and tablets, the phone design on phones.
- On a slow connection a plain screen (with a small spinner after half a second) shows until the design has arrived.

# What's new in Knowledge Gate 1.4.52

## 🔄 "New update available" on every phone, tablet and computer
- When you install a new update (Super admin → Updates), everyone who has the LMS open — in the browser or as the installed app on a phone or tablet — sees a note **"New update available"** with an **Update** button. One tap loads the newest version; ✕ hides the note for an hour.
- The app checks every 5 minutes and whenever it is opened again from the background. Apps opened fresh always load the newest version by themselves.
- This starts working **from the next update** on (devices first need this version once).

## 👪 Parent pages fit phones and tablets
- **New tidy top bar**: the school name, the bell, the parent's photo and a **⋯ menu** (Help & tour, Hall of Fame, العربية, Install app, Sign out). Nothing runs off the screen any more, and the page no longer slides sideways on a phone.
- **Main menu**: Home · This week · Messages · Mail · Timeline · Contests. On a **phone** it sits at the **bottom of the screen** like an app; on a **tablet or computer** it is a row of buttons under the top bar. Unread messages and mail show a red number.
- **Home page on a phone**: the four numbers (homework, marked work, stars, attendance) sit **two in a row**; children's names scroll sideways when there are many; tighter spacing everywhere.
- Works the same in **Arabic** (right to left).

# What's new in Knowledge Gate 1.4.51

## 🔐 Remember me + face / fingerprint sign-in
- **Remember me on this device** (on by default) on the sign-in form: children stay signed in for **90 days** on their own tablet or phone and don't have to type the password again and again. Untick it on a shared computer — then sign-in ends when the browser closes. The school code and login ID are filled in next time.
- **Sign in with face / fingerprint**: after one normal sign-in on a phone, tablet or laptop that has Face ID, a fingerprint reader, Windows Hello or a screen lock, the app asks **"Sign in faster next time?"**. Tap **Turn on** — from then on a big **Sign in with face / fingerprint** button appears on the sign-in page.
- The face or fingerprint **never leaves the device**; the LMS only keeps a secure key (passkey). It works only on the real website address with **https://**.
- Every user can see and **turn off** their devices in their **photo / profile window → Face / fingerprint sign-in**. Locked or blocked accounts and suspended schools cannot sign in this way either.

# What's new in Knowledge Gate 1.4.50

## 📱 Separate sign-in page design for phones (Branding → Design the login page)
- **Computer & tablet** and **Phone** now have their **own designs**: switch the preview at the top of the designer and change each one on its own.
- **Phone: one panel only** — no left and right side. The background (colour, picture or **moving video**) fills the screen and the parts stand in one column on it; the sign-in form sits on its card. Drag parts in and move them just like on the computer. **Start again** makes the phone design from the computer design (with its side panel and background) or only with the form.
- **Computers and tablets** keep the two-sided design — tablets now get both sides too (before, a tablet held upright got the phone view).

## ⏹ Videos can play once
- A **background video** has a new option **Play again and again (loop)**. Switched off, the video plays once and **stops on its last picture**. (The video part already had this option; it now says so.)

# What's new in Knowledge Gate 1.4.49

## 🎬 Videos on the sign-in page (Branding → Design the login page)
- **Moving video background**: the side panel (or the whole page) can play your own video behind the text — silent, looping, with darkening so the text stays readable. In the designer: **Page** → background → **Video (moving background)**.
- **Video part**: drag **Video** onto the page (above or below any part): your own video (plays by itself without sound, loops; optional play / sound buttons) or a **YouTube / Vimeo** link.
- Videos are sent in 8 MB pieces, so big files and slow connections work (MP4 or WebM, up to 150 MB; a short clip of 10–30 seconds loads fastest). When the server has the video tool (ffmpeg), the video is also made smaller for the web (720p) in the background.
- People whose device asks for less motion see a still picture instead of a playing background.

# What's new in Knowledge Gate 1.4.48

## 🎨 Login page designer (Super admin → Branding → Design the login page)
- Design your sign-in page yourself, by **drag and drop**, with a **live preview** for computer and phone.
- **Layouts**: picture panel on the left or on the right, a card in the middle, or a full-screen picture with the form on top.
- **Parts** to drag onto the page: logo, heading, text, picture, bullet points, link button, contact details, install-app button, register-school link and empty space. Drag them into the side panel or the form column, drag them up and down to change the order, click one to change it (text, size, colour, alignment, picture) or remove it. The sign-in form always stays and can be moved.
- **Backgrounds**: your brand colour, one colour, two colours, or your own **picture** (with darkening so text stays readable) — for the page and for the side panel.
- **The form**: no card, a white card or a frosted-glass card, its width, corner roundness and button colour.
- In texts, {name} and {tagline} become your name and tagline. **Save and publish** puts it live at once; **Standard design** brings back the usual page.
- The page stays safe: only known parts, checked colours and links, and your own uploaded pictures are allowed. Without a design, the sign-in page looks exactly as before.

# What's new in Knowledge Gate 1.4.47

## 📖 A flipbook that looks like a real book
- **The binding**: the open pages curve down into the spine in the middle, with a soft shadow in the fold, and the outer edges catch a little light — the two pages no longer look like one flat sheet.
- **Paper**: fine paper fibres and warm shading on every page.
- **The book itself**: a hard cover board under the pages, a little larger than them, with the **spine** showing when the book is closed; the **page edges** show at the side and bottom (thicker on the side with more pages); and the book throws a soft **shadow on the table**.
- **Stiff covers**: the front and back covers turn like hard board on a hinge; the pages in between curl like paper.
- **Turning pages**: a narrow crease and a bright curve along the fold instead of a wide grey band, and a softer shadow on the page underneath.
- Everything else works as before: pull a corner, click a corner, the arrows, thumbnails, search, sound and page elements.

# What's new in Knowledge Gate 1.4.46

## 🗄️ Daily full backup (12:00 midnight UAE time)
- Every night at **12:00 midnight UAE time** everything is saved on the server:
  - the **database** — all schools, users, classes, homework, results, book work, messages and settings;
  - **all uploaded files** — book PDFs, flipbooks, videos, audio, pictures and photos;
  - the **settings file** (with the database passwords needed to restore).
- Backups **do not pile up**: the last 7 nights of the database are kept and older ones are removed automatically; the files are kept as **one copy** that is brought up to date each night (only new and changed files are copied).
- New page **Super admin → Backups**: shows when the last backup ran and what it saved, when the next one runs, and lets you **back up now**, change the time, time zone and how many copies to keep, and **download** a database copy or one **full backup** file (your password is asked first). How to restore is explained on the page.

## 🚫 No pigs anywhere
- No pig word, picture, emoji or icon is used anywhere in Knowledge Gate. The sample games that had one now use a hen 🐔, games already saved on your server are corrected automatically during this update, and the AI is told never to use pigs — its answers are also cleaned, so a pig never appears in generated games, quizzes, lesson plans or Owl's answers.

## 🔔 Notifications on tablets and phones
- On a tablet, a student's notifications opened behind the name banner and could not be seen. They now always open on top; on phones the list fits the screen.

# What's new in Knowledge Gate 1.4.45

## 🔧 Updates finish reliably
- With a bigger update, the app could restart itself while it was still installing: the new version ran, but **Super admin → Updates** kept showing “Installing the new version… taking longer than usual” and the history missed it. The app now never restarts in the middle of an install, writes down the result straight after the files are in place, and **an update that was cut short this way is completed automatically** the next time the Updates page is opened (it then shows the new version and adds it to the history).

## ✨ A cleaner top bar for students
- The student top bar is one tidy white bar: the owl logo, then **one small chip** with the level and stars (🔥 days in a row on bigger screens), then small round buttons (getting started, messages, language, notifications), the photo and 👋.
- On phones and tablets nothing overflows or overlaps any more; on the smallest phones the less important parts step aside.

## 📱 Buttons fit phones and tablets
- The student menu (Home, My Books, Play, Timetable, My Book Work, My Stars) is **one even row** of six buttons with the words **centred** on phones, tablets and computers.

## 📝 Past homework
- New **My homework** page for students (from **All my homework ▶** on the home page): **To do** and **Done before**. Done work shows the date, the score once marked, or “sent — waiting for your teacher”, and opens to see it again.

## 🧭 The tour is always there
- The welcome window now always offers the tour: **Start the tour** the first time, and **Take the tour again** after that (next to the training progress). It also shows when the training progress could not be loaded.

# What's new in Knowledge Gate 1.4.44

## 🖍️ Book work stays saved on the book
- When a student sends a drawing or tracing to the teacher, it is also **saved on that page of their book**: next time they open the page they see their work there, with a badge — 📤 sent, ✅ well done or 🔁 do it again.
- Opening a drawing again **continues from the saved one**, so it can be changed and sent again. If the teacher asks to do it again, it starts fresh. Every send is kept as a **try** (Try 1, Try 2 …); the teacher sees which try it is.
- New **🖍️ My Book Work** page for students: all their work by book and page, the teacher's answer and comment, every try, and a button that opens the page.

## 🦉 Owl answers faster on your own AI server
- Opening Owl now loads the AI model in the background, Owl reads a shorter part of the page and writes shorter answers, and shows how long it has been thinking.
- If the AI takes more than about 70 seconds, Owl answers from the book's own words instead of thinking for minutes. On a server without a graphics card, a small model (for example `qwen2.5:3b` or `llama3.2:3b`) answers much faster than a 7B model.

## 📄 Thicker paper in the flipbook
- A turning page now looks like **thick paper**, not see-through: its back shows the next page solid and white, with a clear edge at the fold, soft shading and a deeper shadow on the page underneath.

## ⛶ Page elements work in full screen
- In full screen, tapping a page element (video, note, picture, drawing, tracing, reading) now opens it **inside the full-screen book**. Before, the browser hid it, so it looked as if it was skipped.
- Videos have a **⛶ Full screen** button, so a video can fill the whole screen; leaving it returns to the book.

# What's new in Knowledge Gate 1.4.43

## 📱 Drawing and tracing fit the screen
- A drawing area or tracing area on a book page now opens **full screen** and the drawing space is made as big as the screen allows — on a phone, a tablet and a computer — with all buttons visible. **No scrolling.**
- Turning a phone or tablet keeps what the child already drew or traced.

## ✋ Pick up the page by its corner
- Press on a page corner and **pull**: the page follows the mouse like real paper. Let go after pulling a little way (about an eighth of the page) and it turns; let go sooner and it falls back.
- Pointing at a corner still folds it up a little, and a plain click on the corner still turns the page at once. The left corner pulls the page back.

# What's new in Knowledge Gate 1.4.42

## 📖 Page corner folds when you point at it
- Move the mouse to a page corner and the corner **folds up a little**, showing a peek of the next page. Move away and it lies flat again. **Click** and the page turns.

## 🎬 Videos open over the book
- A page video now opens **in the middle of the book, as big as the book**. Everything behind it is dimmed so only the video stands out. Close with ✕, Esc or a click outside.

## 🗜 Photo and PDF compression now work on cPanel and CyberPanel
- The image library that compresses photos and PDFs was missing from the server package, so the card said "not available". It now comes with the update.

## ✏️ Drawing on book pages: pencil, sizes and eraser
- The drawing area on a book page now has a **✏️ Pencil** (thin lines) next to the **🖍️ Crayon** (waxy, grainy strokes), the **🪣 Fill** and the **🧽 Eraser**.
- Each of these tools has its own **size**: three quick sizes (small, medium, big) plus a slider.

## 📑 Units and lessons as a dropdown
- In the book's left-hand contents, the units and lessons are now in one **"Units & lessons" dropdown**. Open it, open a unit, and pick a lesson to go to its page.

# What's new in Knowledge Gate 1.4.41

## 📚 Flipbook looks like a real book
- The edges of the pages show on both sides of the open book: the more pages on a side, the thicker the edge.
- Big half-circle arrows at the left and right edge of the book turn the pages.


## 📖 Turning pages: one click on a small corner spot
- Only a **small spot in each page corner** turns the page now (the big curled corner that covered buttons is gone).
- **One click** on that spot turns the page **straight away** — no dragging. Right corner: next page; left corner: back. On phones a swipe still works; the arrows and the toolbar work as before.

## ▶ Page buttons fill the area you draw
- A video, audio or link element shown **as a button** now fills the whole rectangle you drew, with a colour for each kind (video, sound, link) and a gentle animation: a slow pulse, a passing shine and a bouncing icon.

# What's new in Knowledge Gate 1.4.39

## ✏️ Page elements: move, resize, and buttons
- In the element editor (open the book → **✏️ Hotspots**) every element can now be **moved** (drag it) and made **bigger or smaller** (drag a corner or side handle). A click without moving still opens its settings.
- **Video, audio and link** elements have a new option **“Show as a button on the page”**: readers see one clear button — **▶ Play video**, **🔊 Play sound** or **🔗 Open link** — and one tap plays or opens it. You can write your own button text.


## 🗜️ Smaller files, faster opening
- **Photos** (JPG, PNG, WebP) are made smaller automatically after upload: at most 1920 px, 72 dpi, extra data removed.
- **PDFs** are made smaller automatically — now also on servers without Ghostscript (cPanel, CyberPanel): pictures inside are re-saved at screen size; text and drawings stay sharp.
- **Videos** (MP4) become 720p for the web. Super admin → **Updates → File compression → Turn on video compression** adds the free video tool with one click (no Terminal).
- The original is kept when compression does not save at least 10%.

## ✂️ Print PDFs: bleed and trim marks removed
- When a book PDF is uploaded, every page is cut to its finished size, so the **bleed and trim (crop) marks disappear** in the reader and the flipbook. This works for PDFs exported for print with trim information (InDesign, Illustrator, Acrobat).
- For books already uploaded: open the book → **✏️ Hotspots** → **✂️ Remove bleed**.

## 🗑 Delete a page
- In the element editor (open the book → **✏️ Hotspots**) the new **🗑 Delete page** button removes the current page from the PDF, for example an empty white page. Elements on later pages, lesson page numbers and the search text move up by one.

## 📖 Page turning
- **Back** works again: the back arrows, going back with the page number or the contents, in PDF books and flipbooks.
- A **short pull is enough**: drag a page corner a little and let go — the page turns all the way.

# What's new in Knowledge Gate 1.4.37

## 🔧 Small update file accepted more often
- The small **edubooks-lms-update.zip** was sometimes refused with “This update needs new program libraries” although nothing important had changed (indirect libraries differ slightly between builds). Now only the libraries the app uses directly are compared, so the small update works whenever it can.

# What's new in Knowledge Gate 1.4.36

## ⬆️ Updates upload in small pieces (fixes uploads stuck on CyberPanel)
- **Super admin → Updates** now sends the update zip in **8 MB pieces**, with automatic retries and resume, like big book uploads. Web servers in front of the app (OpenLiteSpeed on CyberPanel, Cloudflare, cPanel limits) can no longer stall a big upload.
- New **update-from-zip.sh** in the app folder installs an update from the command line, as a fallback when the browser cannot be used:
  `bash /home/<your-domain>/edubooks-app/update-from-zip.sh /home/<your-domain>/edubooks-lms-public_html.zip`

# What's new in Knowledge Gate 1.4.35

## 🧭 Getting started: a welcome tour and training for everyone
- **First sign-in:** the welcome window says “New here? Take the 1-minute tour”. The tour lights up each part of the menu and explains it, then opens **Getting started**.
- **Getting started** (new in every menu; parents: “🧭 Help & tour”; students: the 🧭 button) lists the training parts for your role, each with a short **Show me** tour that walks through the real menu. Each part gets a ✓ when done, with a progress bar.
  - **Teachers (8 parts):** dashboard & messages, books & whiteboard, lesson planning, homework & exams, AI helpers, classes & reports, games & rewards, teacher training courses.
  - **School admins (7 parts):** overview, teachers/students/parents, classes & timetable, book licences, exams & AI, timeline & competitions, teacher training.
  - **Parents (3 parts)** and **students (3 parts)** with simple, friendly steps.
- **Take the tour again** at any time with “Take the tour” on Getting started, and “Start my training again” resets the ticks.
- Until the training is complete, the welcome window shows “Your training: 3 of 8 parts done — continue”.
- **School admin → Teacher training** now shows, for every teacher, whether they took the tour and how many training parts they finished.

# What's new in Knowledge Gate 1.4.34

## 🔑 Sign-in page: school login first, staff login hidden
- The sign-in page now shows only the big **School login** (for students, parents, teachers and school admins). The “Publisher staff” tab is gone.
- Publisher staff (super admin, editors, sales team) sign in with the **tiny key icon** under the Sign in button, or open **/login?staff=1** directly (good to bookmark).

# What's new in Knowledge Gate 1.4.33

## 🪪 Login cards with the current passwords
- **Download logins** (students, teachers, parents or the whole school) has a new button: **Login cards with current passwords**. It prints the colourful cards with school code, login ID, password and a **QR code**, and nobody's password changes.
- People without a password on file (they chose their own) are left out and counted, so you can make new passwords for just them. **New passwords and login cards** still works as before.
- Parents' cards and lists now say whose parent they are (“Parent of Ali Khan”).

## 🤝 Sales team: each salesperson sees only their schools
- **Super admin → Schools** has a new **Salesperson** column. Choose a member of the sales team for each school, and filter the list by salesperson (or “Not assigned”).
- A sales login now sees only **its own schools**: the ones assigned to it, its demo school, and schools it registered itself (those are assigned to it automatically). That applies to **Schools, Orders, Licences and the Sales dashboard**. Other schools cannot be opened.
- The super admin still sees everything.

# What's new in Knowledge Gate 1.4.32

## 🖥️ Install on CyberPanel (OpenLiteSpeed)
- The same zip now installs on **CyberPanel** servers (for example a Hostinger VPS with the CyberPanel template). Extract it in the website's `public_html` with File Manager and open the domain.
- The wizard now **first asks where you are installing: cPanel or CyberPanel** (it suggests the one it detects), and sets itself up for that panel. With CyberPanel, instead of the cPanel “Setup Node.js App” message, after **Install** it shows **one command** to paste into CyberPanel → **Terminal**, with a Copy button.
- That command (`setup-cyberpanel.sh`) starts Knowledge Gate as a service that restarts by itself (after updates and reboots too), connects the domain to it, restarts the web server and issues SSL. Running it again is safe.
- The app can now listen on the server only (`HOST=127.0.0.1`), so it is reachable only through the website.

# What's new in Knowledge Gate 1.4.31

## 🗳️ Competitions: one vote, secret ballot
- **One vote per person per competition.** Once given, a vote cannot be changed (the app asks “It cannot be changed” before voting). After voting, the vote buttons disappear and your choice shows “✓ My vote”.
- **Nobody in the school sees who voted**: not school admins, teachers, students or parents. Everyone sees only **how many votes** each entry has.
- **Super admin → Competitions** (new): every school's competitions with entries and votes. **Who voted** shows, for each entry, the people who voted for it (name, login, student/teacher). Each look is recorded in the audit log.

# What's new in Knowledge Gate 1.4.30

## 📚 Book licences: tick books → Assign to class
- **Book licences** now lists every book (English, Maths, Science, Urdu, Arabic …) with a tick box, its **student seats** and **teacher seats** (used / total · free) and the **classes** that have it.
- Tick one book, several, or **Select all** → **Assign to class** → tick the classes (or “tick all” for a whole grade). Before you confirm, a table shows per book: already have · will get it · no seat · **seats left after**.
- On assign, **every student of the class gets a student seat** and **the class teachers get a teacher seat**, all at once. The book stays on the class: students who join the class later, and teachers put on the class later, get it **automatically**.
- **Manage** a book to add or remove single people, as before. It also shows “Classes with this book” and an **Assign to class** button.
- Click **×** on a class to take the book off that class. You can also take back the seats of that class. Student seats older than the undo period stay with the student and move only by Transfer.
- The separate “Give books by class” page from 1.4.29 is replaced by this.

## 🔧 Fix
- Whiteboard “Speak live”: after the 9th voice piece, students could hear pieces in the wrong order. Fixed.

# What's new in Knowledge Gate 1.4.29

## 🎒 Give books by class (school admin)
- **Book licences → Give books by class** (also in the sidebar). Three easy steps:
  1. **Grade** — tap a grade (e.g. KG).
  2. **Sections** — all its sections are ticked (KG – Rose, KG – Tulip …); untick any you want to leave out.
  3. **Books** — the books for that grade appear ticked, each showing **seats free** and **how many in these sections already have it**.
- **Check and give** shows, per book: already have · will get it · no seat (with names) · **seats left after**. Then **Give books now** gives every student a student seat and the **class teachers** a teacher seat — several books and several sections in one click. People who already have a book are skipped.
- **⚡ Automatic**: switch it on for a book and everyone in the book's grade gets it now, and every **new student** put in a class of that grade (and every teacher put on such a class) gets it by themselves, while seats last.
- “Show books of other grades too” lets you give a book to a grade it was not made for.

# What's new in Knowledge Gate 1.4.28

## 🖍️ Live whiteboard: book → part → lesson → page, with a preview
- **Start a whiteboard → Write on** a book: the **Book part** list now shows every part with pages — parts uploaded as a PDF **and parts uploaded as flipbook pages** (before, those showed “No pages uploaded”). With one part it is chosen for you.
- Then choose a **Lesson** (optional — it jumps to the lesson's page) or type the **Page**, and see the **preview** of the book pages: click a page to choose it.
- **Start live** opens that page on the board, ready to write on. Flipbook pages work on the board too.

## 🎤 Speak live — students hear the teacher
- On the live board the teacher presses **🎤 Speak live** (a small bar shows the microphone is working). Students see **🔊 Your teacher is speaking — tap to listen** and hear the teacher about 3 seconds later, while watching the board. **Stop** any time; it also stops when the lesson ends.
- Works through the normal school internet without any extra set-up. Nothing is recorded: the sound pieces are deleted after 2 minutes.

## 🔧 Fixed
- On some students' screens the book page on a live board was drawn upside down and too small.

# What's new in Knowledge Gate 1.4.27

## 🏆 Competitions
- **School admin → Competitions → ➕ New competition**: choose the kind — 🎤 Singing, 🎨 Art, ✏️ Drawing, 📜 Poetry, 📖 Quran recitation, 🐝 Spelling, 📚 Storytelling, 🔬 Science, ⚽ Sports or other — write what to do, choose **what students send** (📷 a photo, 🎤 a voice recording, ✍️ writing, or any), **which classes** take part (or the whole school), optional closing dates, and **who votes** (students, teachers or both). Students, parents and teachers are told.
- **Students take part** from their home page (🏆 Competitions card): take a photo of their work, record their song or recitation, or write their poem — and change or take back their entry while entries are open.
- **Teachers** (sidebar → Competitions) see **who is taking part** class by class (✓ entered / not yet), look at and listen to the entries, and vote.
- When the school admin presses **🗳️ Open the voting**, students and teachers **vote for their favourite** — one vote each, which they can change; nobody can vote for their own entry. Students do not see the vote counts until the results; teachers and the admin do.
- **🏆 Announce the results**: 1st, 2nd and 3rd place are suggested from the votes (change them as you like), add a message, and optionally **📰 post the winners on the timeline** and **🏛️ put the 1st place in the Hall of Fame**. Everyone, and the parents, get the results; the winners are shown with 🥇🥈🥉.
- Parents see the competitions of their children's classes and the results.
- Demo data: a poetry competition with voting open and a finished spelling bee.

## 🏛️ Hall of Fame: edit and delete on the board
- The school admin now has **✏️ edit** and **🗑️ delete** right on every card of the Hall of Fame board (as well as in the list).

# What's new in Knowledge Gate 1.4.26

## 🗓️ Day lesson plans go on the weekly plan by themselves
- A lesson plan with a **date** now has **“🗓️ Also put it on my weekly plan for that day”** (ticked). When you save, it appears on that day of your weekly plan for that week and class — the week is made if there is none yet. You see “Lesson plan saved — and added to your weekly plan”.
- Change the date and it **moves** on the weekly plan (it is never added twice). Untick it, or delete the lesson plan, and it comes off the week.
- On the weekly plan each such entry has **📝 Lesson plan** to open it. “📅 Plan my week (automatic)” puts its lesson plans on the weekly plan too.

## 🧪 Demo data: everything in Sunrise Grammar School (Demo)
- **Super admin → Demo data → Load demo data** now also fills **Sunrise Grammar School (Demo)** with all the newest features: the school news timeline (6 posts with pictures and events), the 20 ready-made games (Penalty kick, Running race, Whack-a-mole…), 3D pictures for the demo accounts, **stickers and a note from the teacher** on a student’s homework and drawing, a **class goal** (60 stars → 🔬 Science experiment day) and the school’s own rewards, a **Hall of Fame** (principal, vice principal, teacher of the year and three brilliant students), and **three lesson plans for this week on the weekly plan** with a library visit. The parents’ **📅 This week** summary has something to show.
- **Remove all demo data** removes all of it again.

# What's new in Knowledge Gate 1.4.25

## 🏛️ Hall of Fame: choose the student by class and section
- When adding a brilliant student, choose **1. the class**, then **2. the section** (with the number of students), then **3. the student** from that section.

## 🎁 Class rewards: learning rewards
- New ready-made **learning rewards**: 📚 Library visit, 🔬 Science experiment day, 🧩 Puzzle and brain-games time, 🌍 Educational trip, 🎭 Class play or show, 💻 Computer and coding time, 🌱 Plant a class garden, 🐝 Spelling bee party, 🗣️ Choose the next class read-aloud book, 🏅 Certificates for everyone, 👩‍🔬 Visit from a guest expert (and 📖 Story time with the teacher). In the list they are grouped: **Our school's rewards**, **Fun** and **Learning rewards** (also in Arabic).
- “Pyjama day” was removed from the ready-made rewards.

# What's new in Knowledge Gate 1.4.24

## 🎁 Class rewards: your own rewards, for teachers and the school admin
- New **Class rewards** in the sidebar of **teachers** and the **school admin**.
- **Our school's rewards**: teachers and the school admin add their own rewards (pick an emoji, type the reward, e.g. 🍦 Ice-cream Friday). Everyone in the school can choose them for a class goal. Whoever added a reward (or the school admin) can remove it.
- When starting a goal you can also choose **✏️ Other reward…** and type one just for this time (and add it to the list).
- The school admin can start and follow star goals for **every class**.

## 🏛️ Hall of Fame
- **School admin → Hall of Fame**: add **brilliant students** (award, achievement, year) and the **leadership** — principal, vice principal, honoured teachers (role and a few words). Choose a person from the school (their own photo is used) or a 3D picture.
- A beautiful gold board shows **🎖️ Our leadership** and **🌟 Our brilliant students**. Students and parents find it on their home page; teachers in their sidebar.
- **Only the school admin controls it**: show it or not, and separately for **teachers**, **students** and **parents**.

## 🗓️ Weekly plans made by hand
- **Lesson planner → 🗓️ Weekly plans → New week**: for each day of the week press **+ Add** and choose the **book**, then the **part** of the book (Student Book Part 1, Part 2, Homework book, Workbook, Flashcards, Posters, CD…), the **lesson** (optional — its pages are filled in) or just the **pages**, the **resources** of that part or lesson, what the class will do and the homework. Or add something without a book (library visit, assembly…).
- Saturday and Sunday can be shown too. Every entry has **📖 Open the page**. **Print** gives a clean one-page table of the week.
- “📅 Plan my week (automatic)” is still there to fill a week from the book index in one click.

## 🔧 Fixed
- 3D pictures in some lists showed far too big.

# What's new in Knowledge Gate 1.4.23

## 🏅 Stickers and voice notes on children's work
- When a teacher marks homework or a test (**View** on a student), or opens **Book work** (tracing, drawing, reading aloud), there is a new box: tap stickers — **⭐ Great!, 👏 Well done, 🌟 Super star, ✍️ Neat work, 📚 Great reading, 🧠 Clever thinking, 🎨 So creative, 📈 Big improvement, ❤️ Kind helper, 💪 Keep trying** (up to 5) — **record a short voice note** and add a line. It is saved at once.
- The child sees big stickers and can **listen to the teacher's voice** on their homework result and on the book page; the student home shows **🏅 Stickers from my teacher**. Parents see them on their page and in the weekly summary. The child and the parents get a notification.
- Only the child, their parents and their teachers can play the voice note.

## 🏆 Class reward board
- On the teacher dashboard: start **one goal for the whole class**, e.g. **90 stars → 🎉 Class party** (or extra playtime, movie time, pyjama day, free art time, story time). A good number of stars is suggested from the class size.
- Every star counts for the class: games, homework, book work and the teacher's stickers — **no ranking of children**.
- Students see the goal filling up on their home page; when it is reached there is confetti and everyone (and the parents) gets a “🎉 Our class did it!” notification.

## 📅 Plan my week
- **Lesson planner → 📅 Plan my week**: choose the class, the book and the week. The next lessons of the book are put on the days of the week — following the class **timetable** for that subject when there is one — and **holidays from the school calendar are skipped** (e.g. Commemoration Day, UAE National Day). Untick any lesson, then **Make the lesson plans**. Each plan opens in the planner, where **Write with AI** fills in the steps.
- The next week starts after the last lesson planned.

## 📅 The parents' weekly summary
- Every **Friday afternoon** (UAE time), each parent gets **their child's week**: stars, homework done (and score), games, stickers and voice notes from the teacher, book work, attendance, **what the class learned**, anything **not handed in**, and **what is coming next week** (holidays, events, homework due). It comes as a notification, and by email when email is switched on.
- Parents can open it any time: **📅 This week** on their home page (English and Arabic).
- The day and time zone can be changed on the server: `DIGEST_DAY` (default Fri) and `DIGEST_TZ` (default Asia/Dubai).

# What's new in Knowledge Gate 1.4.22

## 🎮 Three new games
- **⚽ Penalty kick** — the answers sit in the goal; the right one is a **GOAL!** past the keeper, a wrong one is saved. A scoreboard shows every shot.
- **🏃 Running race** — every right answer is a big step towards the finish line; the rival (🐇 rabbit, 🐢 turtle, 🐕, 🐎, 🦊 or 🚗) runs on a clock. The teacher sets how fast the rival runs.
- **🔨 Whack-a-mole** — moles pop out of nine holes holding letters, numbers or pictures; bonk only the right ones before the time is up. They get faster as you go.
- Teachers and the super admin make them like a quiz (questions with 2–4 choices) or like Bubble pop (what to bonk and what not).

## 🎁 20 ready-made games
- **Game library → 🎁 Add ready-made games** adds 20 games for every school in the **⚽ Sports** and **🎲 General games** collections: Penalty kick (adding, sports quiz), Running race (times tables, animal sounds), Whack-a-mole (even numbers, sports balls, vowels), sports memory and sorting, a fingers workout, colour memory, counting fruit, land/sea/sky, shapes, healthy habits, word building, listening, number bubbles, tracing 1–5 and Arabic letters ا ب ت ث. Already added games are not added twice.
- **Load demo data** adds them too.
- On the students’ Play page the book sections come first, then ⚽ Sports and 🎲 General games.

## 🧸 3D pictures instead of a photo
- In **My photo**, everyone can now also choose a picture: **teachers**, **students** (girls and boys, with and without hijab, different skin tones, graduates), **animals** (owl, panda, fox, tiger, koala…) and **study** pictures (books, rocket, star…). They are colourful 3D pictures (Fluent Emoji 3D by Microsoft, MIT licence).
- The picture shows everywhere a photo does: the top bar, the welcome window and the timeline. Choosing a picture replaces the photo, and a new photo replaces the picture.

## 📰 Sample news for demos, and “new posts” in the welcome window
- A sales person’s new demo school now comes with **6 sample posts**: Sports Day (pinned event), seeds in the garden, the art gallery, a Science Fair event, Reading Week and National Day — each with a drawn picture (no real children). Demo accounts get 3D pictures. An existing demo school gets them with **📰 Add sample news** on **My demo accounts**. **Load demo data** adds them to the demo school as well.
- The **welcome window** now says **“You have N new posts on the timeline”** when the school or the child’s class has posted since the timeline was last opened (students, parents, teachers and school admins). A click opens the timeline.

# What's new in Knowledge Gate 1.4.21

## 📰 School timeline
- New **Timeline** page for teachers and the school admin: share **news, photos (up to 8) and events** — for the **whole school** or **one class**.
  - **📰 Post**: text and photos (made smaller automatically, so posting from a phone is quick).
  - **📅 Event**: name, date and time, place — shown in **Coming up** at the top of the timeline.
  - The school admin can **📌 pin** a post to the top. The writer (or the school admin) can edit or delete a post.
- **Students** (📰 School news on their home page and at /learn/timeline) and **parents** (on their home page and at /parent/timeline) see the school's posts and those of their own / their children's classes — never other classes.
- Everyone can react with ❤️ 👏 😊 🎉 ⭐. Photos open large and can be swiped through.
- Students and parents get a notification for class posts and for events; staff for school events.

## 🎮 Game collections: General games and Sports
- In **Super admin → Game library**, any game can also be put in the **🎲 General games** and/or **⚽ Sports** collections — with or without a book. Published games in a collection are offered to **every school**: teachers can assign them, and students find them on the Play page under **⚽ Sports** and **🎲 General games**.
- The game library has a new **Collections** column and filter.

## 🔧 Fixed
- Saving a game attached to a book showed **“property engine should not exist”**. Fixed (for the super admin and for teachers).
- When a game's book is not on sale any more, the Book box now shows it instead of “— none —”.
- Parents could not add a photo or see the welcome window (1.4.20). Fixed.
- On small phones the student header no longer sticks out of the screen.

# What's new in Knowledge Gate 1.4.20

## 📷 Profile photos for everyone
- Every user — super admin, sales, school admin, teacher, student and parent — can add their own photo: click your picture (or initials) at the top of the page → **Add a photo / Change photo / Remove**. The picture is made square and small automatically.
- Click a photo to **open it large**.
- A photo is seen only by people in the same school and by the publisher's team. Only the person themselves can change it (not someone signed in as them).

## 👥 Team: logins for the sales team (and editors)
- New page **Super admin → Team**: add a team member with a **username and password**, choose the role (**Sales**, Editor or Super admin), make a new password, suspend or reactivate. The first password is shown until the person picks their own.
- Sales people sign in on the **Publisher staff** tab.

## 🎁 My demo accounts (for every sales person)
- New page **My demo accounts**: one click makes the sales person's **own demo school** — a school admin, a teacher, two students and a parent, in a ready **Demo Class**, with trial licences for the books, valid for a year.
- **Open as teacher / student / parent / school admin** with one click to give a demo (a bar at the top takes you back), or **Copy sign-in** to give the details to a customer.
- **New passwords** after a customer has tried the accounts; **Renew for a year**.
- A sales person can open only the accounts of their own demo schools — never real schools.

## 🌅 Welcome window with the important things
- After signing in, everyone sees a greeting for the time of day **where they are** (from their own device's clock): **Good morning ☀️, Good noon 🌞, Good afternoon 🌤️, Good evening 🌆 or Good night 🌙** — also in Arabic — with their photo, today's date, time and time zone.
- Below it, **Important today**: what is waiting (homework to do and due soon for students, answers to mark for teachers, licences ending for school admins, demo schools ending for sales) and the most important unread notifications. A click opens it.
- It shows once for each part of the day.

# What's new in Knowledge Gate 1.4.19

## 🗓️ Children's data is kept for 30 days, then deleted automatically
- **Watched (online) tests:** camera photos, screen pictures, room panoramas and scan videos are kept for **30 days** after each student's test, then deleted automatically (before: 90 days). The teacher can still delete them earlier.
- **Children's voice recordings** (voice messages, read-aloud answers, book readings) are also kept for **30 days**, then deleted automatically. A voice message in a chat then shows “🎤 Voice message (removed after 30 days)”. Staff recordings are not affected.
- **The school is told:**
  - when a teacher publishes a watched test, the teacher and the school admins get a notice that the pictures are kept 30 days and then deleted;
  - **a week before** deletion, the teacher and the school admins get a reminder with the date (“📷 Test photos will be deleted on …”), so they can save anything they need;
  - the school admins also get a weekly notice when children's voice recordings are due for deletion.
- The number of days can be changed on the server with `PROCTOR_KEEP_DAYS` and `VOICE_KEEP_DAYS` (default 30).

## 🛡️ A clear message in English and Arabic before the camera and screen share
- Before a watched test, students see a clear message **in English and Arabic** (always both, whatever language the app is in): the camera, screen sharing and room scan are **only for the security of the test**, so every student answers on their own without copying — **it is not hacking**; only the teacher and the school see the pictures; nothing is recorded before Start; pictures are deleted after 30 days.
- The student must tick **“I understand / أفهم ذلك”** before the camera, room scan or screen share can be turned on.
- The same message is in the notice students and **parents** get when the test is published, and on the phone room-scan page.

## 🔧 Fixed
- Deleting a child's data (erasure) could fail when the child had sent voice messages without text. It now works, and the message shows “🎤 Voice message (removed)”.

# What's new in Knowledge Gate 1.4.18

## 🌄 Room panorama: the whole room, also with a PC camera
- **It does not stop by itself until the whole room is scanned.** The scan finishes only when the camera is back where it started (the app recognises the first picture again) or a full turn is covered; a percentage shows how far the student is. There is no time limit and no early “Done”.
- If a scan really cannot be finished (e.g. plain walls), after 90 seconds the student may send it **unfinished** — the teacher then sees **⚠ unfinished — 45% of the room**, also as a warning in the Watch column and the Live view. A full scan shows **✅ whole room**.
- **Computers whose camera cannot turn** (desktop PCs, all-in-ones): the student presses **📱 My camera cannot turn — scan with my phone**. A **QR code** appears; the student scans it with a phone, does the room scan there (with the phone's back camera, no login needed), and the computer continues by itself. The teacher sees **📱 made with a phone**. The link works only once, only for that student and test, for 20 minutes.
- On a laptop: hold the laptop and turn on the spot; with a USB camera: unclip it and turn it around.

## 🖋️ Tracing: pen size, colours and the Arabic qalam
- Tracing (book pages and the Tracing game) now has a pen toolbar: **8 colours**, a **size** slider, **↶ Undo**, and two pens:
  - **✏️ Pen** — a round pen with an even line;
  - **🖋️ Arabic qalam** — the broad, slanted calligraphy nib (about 70°): lines are thick or thin depending on the direction, like real Naskh writing. It is chosen automatically for Arabic letters.
- With a stylus (e.g. Apple Pencil), pressing harder makes the line thicker. Each child's colour and size are remembered on their device.

# What's new in Knowledge Gate 1.4.17

## 🌄 Watched tests: the room scan is now a panorama
- **Show your room (panorama):** the student presses **🔄 Start the room panorama**, holds the camera (or turns the laptop) and turns slowly all the way around. The app joins the camera pictures into **one wide picture of the room** — like the panorama mode of a phone — while the student watches it grow on screen.
  - The live camera stays on, with what to do (“Keep turning slowly — show the walls…”), a progress bar and a REC timer.
  - Turning too fast shows **🐢 Slower please**, and pictures that do not fit are left out, so the panorama stays correct.
  - It stops by itself when the room is covered (or after 40 seconds); **✓ Done** stops it earlier. **Scan again** is possible before starting.
- A **short video of the scan** is recorded at the same time (small, low quality), in case the teacher wants to see it moving.
- **For the teacher:** in the Watch column, the student's record now starts with the **🌄 room panorama** (scroll sideways, click to enlarge) and the **🎥 scan video**.
- Students are told before starting that their teacher will see a panorama and a short video of their room. Both are kept with the other test photos (deleted after 90 days, or by the teacher).

# What's new in Knowledge Gate 1.4.16

## 🎮 Games look and sound more real
- **Natural voice in every game.** Instructions, words and praise (“Pop the letter B!”, “Well done!”) are spoken with the natural voice (when installed — Settings → Natural voice), otherwise with the device voice.
- **Real sound effects** (free CC0 sounds, built into the LMS — nothing is loaded from outside):
  - a happy chime for every correct step and a soft “oops” for a wrong one in **all games**;
  - **applause** at the end (bigger with a fanfare for ⭐⭐⭐);
  - a **real bubble “plop”** in Bubble Pop (bigger bubbles sound deeper), a coin sound for stars and a special sound for 3 right in a row;
  - **chalk scratching** in Air Writing, a **pencil** sound in Tracing and a **crayon** sound in Colouring — they follow how fast the child moves;
  - a soft room echo on all sounds; the 🔊 button turns everything off.
- **More real looks:**
  - Bubble Pop: real **soap bubbles** — clear, with a rainbow shimmer, shiny highlights and a wobble — that burst into **water droplets**;
  - Air Writing: real **chalk** on the board — grainy, dusty lines and falling chalk dust;
  - every game: a big **⭐ +1** pops up for each correct answer.

# What's new in Knowledge Gate 1.4.15

## 🎤 Read aloud on book pages — and the teacher answers
- New page element **🎤 Read aloud** (✏️ Hotspots → draw a box → Read aloud). Put the box over the words to read (or type them). The student sees the words, taps **🎤 Tap to start reading**, reads, listens back, and presses **📤 Send to teacher**.
- **Teacher → Book work** now has tracing, drawings **and readings**: press ▶ to listen. For every piece of work the teacher answers **✅ Well done** or **🔁 Do it again**, gives ⭐–⭐⭐⭐ and writes a comment. The student sees the answer the next time they open that element (e.g. “🔁 Your teacher asks you to do it again ⭐⭐ ‘Read a little slower.’”).
- Staff opening tracing, drawing or read-aloud elements now see a note that students get **📤 Send to teacher** there (the button only sends for students).
- Read-aloud questions in homework, quizzes and tests work as before: the student records, the teacher listens when marking and gives the points.

## 🎮 Games fit the screen
- Every game has a **⛶ Full screen** button; camera games open full screen automatically. The play area now fits the screen on **phones, iPads and computers** without scrolling (checked on iPhone, iPad and a 1366×768 laptop).
- Camera games are lighter on iPads and phones (less drawing work on high-resolution screens), pause when the app is in the background, and switch to the safe tracking engine if the fast one does not start within 10 seconds. While loading, they show “the first time, hand tracking takes a few seconds”.

## 🛠 Fixed: back button after making a flipbook
- “✏️ Add videos & elements” and “👁 Preview as student” opened the book in a new browser tab, so Back did not work there, and the reader's ← went to the home page. The book now opens in the same tab, and ← returns to the page you came from (e.g. the book builder).

# What's new in Knowledge Gate 1.4.14

## 🛡️ Watched tests: live view for the teacher, better camera preview
- **Camera preview fixed and bigger.** As soon as the camera is on, the student sees a large live picture (like a mirror). It **stays on during the room scan**, with the instruction on top (“Turn to your right…”) and progress dots. After sharing, the student also sees a small preview of the **shared screen**.
- **🔴 Live view for the teacher.** On a published watched test, the new **Live view** button shows a tile for every student: their **shared screen with the camera picture in the corner**, updated every few seconds, which **question they are on** and how many they answered, and warnings (left the page, stopped sharing). Click a student to see the screen and camera big, or open the saved photos and timeline. Students who have not started or have handed in are shown too.
  - Only the newest picture of each student is kept for the live view, and it is deleted when the student hands in. The random photos are still saved as the record of the test (deleted after 90 days).
  - Before starting, students are told that the teacher sees their camera and screen live.
- **Read-aloud questions in watched tests.** Add a question of type **Read aloud 🎤**: the student taps “Tap to start reading”, reads, and stops; the recording is handed in with the test. When marking, the teacher presses ▶ to listen and gives the points.
- More reliable copy-paste/AI check: it now waits until the hand-in is fully saved.

# What's new in Knowledge Gate 1.4.13

## ✋ “Show me fingers” — counts correctly, and shows the child's real hand
- **More accurate counting.** Fingers are now counted from the hand's 3D shape (is each finger straight, and does it reach out from the palm), so it works however the hand is turned: palm or back of the hand to the camera, tilted, sideways or upside down. On our test photos (fists, 1, 2 and 5 fingers, both hands, turned 0°, ±35° and 90°) every finger was counted correctly; before, an open hand seen from the back often counted as 4.
- **Steadier.** The count is smoothed over half a second, and a short wobble no longer empties the “hold” bar.
- **The real hand is shown — only the hand.** In this game the child sees their own hand, cut out along the tracked hand with a coloured outline (yellow, and purple for a second hand). The face, the room and the background are never shown, recorded or sent.
- Air writing uses the same better finger check for the “pen” (one finger up).

# What's new in Knowledge Gate 1.4.12

## 📷 Camera games — better, and the child's picture is never shown
- **No camera picture on screen.** The camera is only used to find the hands. The child, the room and the background are never shown (and still never recorded or sent). Instead, a **cartoon hand** (a happy yellow glove; a purple one for the second hand) moves exactly like the child's hand, on a game scene.
- **Camera check first.** Before each game: “Show your hand to the camera”. It helps the child get ready — “Come a little closer”, “Move back a little”, “It is too dark — turn on a light” — and starts the game when the hand is found (👍). “Play with touch instead” skips it.
- **Bubble pop:** a sunny sky with drifting clouds, pop sounds and bursts, “+1” and 🔥 streaks for several right pops in a row, a shake for a wrong bubble, and bubbles that get a little faster as the game goes on. The timer starts after the camera check.
- **Show me fingers:** a party scene, the cartoon hand(s), the number of fingers seen with ☝️ icons, a progress bar while holding, confetti and a happy sound for the right answer.
- **Air writing:** a green **chalkboard** with glowing yellow chalk, a chalk tip that shows where the finger is (bright when writing, faint when the hand is open), and sounds for stars.

# What's new in Knowledge Gate 1.4.11

## 📷 Camera games — play with your hands
Three new games (Games → New game). The camera sees the child's hands; **hand tracking runs on the device itself** (built into the LMS — no outside service), and the camera picture is **never recorded or sent anywhere**. Every game also works with a finger on the screen or a mouse, so devices without a camera can play too.
- **🫧 Bubble pop** — bubbles with letters, numbers, words or pictures float up. The child points a finger in the air to pop the right ones (e.g. “Pop the letter B!”), and not the others. You choose what to pop, what not to pop, how many to win and the time.
- **✋ Show me fingers** — “Show me 3!”, “2 + 2”, or pictures to count (🍎🍎🍎). The child holds up fingers (one or both hands, 0–10); the camera counts them and accepts the answer when it is held for a moment. Children can also tap the number.
- **☝️ Air writing** — write a letter or number in the air over a dotted letter: point with one finger to write, open the hand to lift the pen. The writing is checked like tracing and gives stars (any script: English, Arabic…).
- Works best on a laptop or tablet with a front camera, in good light, with the hand about half a metre from the camera. On slower computers the tracking automatically runs less often so the game stays smooth.
- Assign them to a class like any other game, or put them on a book page with a 🎮 Game element.

# What's new in Knowledge Gate 1.4.10

## 🇦🇪 UAE academic calendar
- The academic calendar now follows the **UAE only**. The old “typical dates” (other countries' terms and holidays) are gone; entries you added or edited yourself are kept.
- It holds the **UAE Ministry of Education unified school calendar** for **2026–27, 2027–28 and 2028–29**, shown to every school:
  - **2026–27:** school starts **31 Aug 2026** · mid-term break **12–18 Oct** · winter break **14 Dec 2026 – 3 Jan 2027** · Term 2 from **4 Jan** · spring break **5–11 Apr 2027** · last day **2 Jul 2027**.
  - **2027–28:** starts **30 Aug 2027** · mid-term **11–17 Oct** · winter **13 Dec 2027 – 2 Jan 2028** · spring **27 Mar – 2 Apr 2028** · last day **30 Jun 2028**.
  - **2028–29:** starts **28 Aug 2028** · winter **11 Dec 2028 – 1 Jan 2029** · spring **29 Mar – 1 Apr 2029** · last day **29 Jun 2029** (some dates still to be confirmed by the Ministry).
- **UAE public holidays:** Commemoration Day (1 Dec), **National Day — Eid Al Etihad** (2–3 Dec), **Eid Al Fitr**, **Arafat Day**, **Eid Al Adha** and **Hijri New Year**. Islamic holidays are marked **(expected)** — they depend on the moon sighting, so check the official announcement.
- UAE school days: **Flag Day** (3 Nov), **Emirati Children's Day** (15 Mar) and the start of **Ramadan** (shorter school hours).
- Super admin: the new **🇦🇪 UAE calendar** button loads the calendar again (for example after deleting entries by mistake).
- Note: private schools following the Indian, Pakistani or Bangladeshi curriculum use their own year; their school admin can add their own terms as school events.

## 🛠 Fixed: “Page out of range” when adding an element
- Adding an element (tracing, video, note…) on a later page (e.g. page 21) could fail with **“Page out of range”**. The book part still had the page count typed when it was created, because the app could not count the pages of modern (compressed) PDFs.
- The page count now always comes from the PDF itself. After the update, the app checks the page count of every PDF already uploaded, once, in the background — and until a book is checked, no page of it is refused.

# What's new in Knowledge Gate 1.4.9

## 🔎 Copy-paste and AI-writing check (teachers only)
- For every written answer (short answer, fill in the blank) in homework, quizzes and tests, the app notes **how the answer was made**: how much was **pasted** (or dropped in), how much was **typed**, and how long the student spent on it.
- Every longer answer (60+ letters) gets an **AI-written estimate (0–100%)** with the reasons, e.g. “typical AI words: furthermore, moreover”, “long dashes (—)”, “writing level well above the class”, “pasted in”. It takes the class's grade into account.
- If your school has an AI service connected, the AI also reads the answers (one request per hand-in, counted in the monthly AI limit; no names are sent). Without one, the built-in rules are used — shown as “(rules)”.
- **Students never see any of this.** Nothing changes on their screen, pasting is not blocked, and the check is not in their results or reports.
- **Where teachers see it:** a new **Check** column in the results (📋 copied, 🤖 AI %, or ✓ looks own work), and under each answer when marking.
- Earlier tries keep their own check.
- Please treat it as a **hint, not proof**: talk with the student before deciding. It is a good idea to mention in your school's exam rules that online work may be checked for copying.

# What's new in Knowledge Gate 1.4.8

## 🛡️ Online exam safety
- New section **Online exam safety** when you make an assessment. Turn on any of:
  - **🔄 Room scan before starting** — the student turns the camera slowly around the room (6 guided photos: left, behind, right, desk and floor, hands).
  - **📷 Camera photos at random times** — about one photo every 35–100 seconds while they work. A small **● REC** camera picture stays in the corner, so the student always knows.
  - **🖥️ Whole-screen pictures at random times** — the student must share the **entire screen** (not one window or tab); a picture is taken about every 45–120 seconds, so you can see if another app, website or chat was open.
- For every watched test the app also logs when the student **leaves the page or switches to another app**, and for how long.
- Before starting, students see exactly what will be recorded. Nothing is recorded before **Start**, and recording stops when they hand in.
- If the student stops screen sharing or the camera during the test, a red bar asks them to turn it on again, and you see **⚠ Stopped sharing the screen**.
- **For the teacher:** the results table gets a **Watch** column (📷 photos, 🖥️ screen pictures, ↗ how often and how long they left the page, ⚠ warnings). Click it to see all pictures (click one to enlarge) and the timeline.
- **Privacy:** photos are kept for 90 days and then deleted automatically (change with `PROCTOR_KEEP_DAYS`). You can delete all photos of an assessment at any time. Only the student's teachers and the school admin can see them.
- Limits: screen sharing works on computers (Chrome, Edge, Firefox), not on phones and iPads — you see **⚠ Device cannot share its screen** for those. A website cannot see other devices (e.g. a second phone) — the camera photos help there.
- Fixed: the website did not allow the camera at all (security setting). It now allows the camera and screen sharing for this site only.

# What's new in Knowledge Gate 1.4.7

## ⏱️ Timer and tries for homework, quizzes and tests
- **Time limit (minutes)** — new setting when you make an assessment. Students see “You have 10 minutes” and press **▶ Start**; a countdown shows at the top (yellow in the last 5 minutes, red in the last minute). When the time is up, their answers are **handed in automatically**. Without a time limit, students still see a clock counting how long they have been working.
- **Start and hand-in times** — the app keeps when each student started and when they handed in, measured on the server (changing the device clock does not help). Closing the page does not restart the clock.
- **Up to 3 tries** — new setting **Tries allowed** (1, 2 or 3). After handing in, students see their score and **🔁 Try again**. The correct answers are shown only after the last try, so the next try is not just copying. The last try counts.
- **For the teacher** — the results table has a new **Time taken** column: for every try, when it started, when it was handed in, how long it took, and its score. Work handed in long after the time limit is marked **over time**. Very short times, or a much better score on a later try after a long gap, can show that a student had help.

# What's new in Knowledge Gate 1.4.6

## 〰️ Tracing along a path you draw
- In a **✍️ Tracing** element, choose what children trace: **📄 what is printed here** (letters in the book), **🔤 letters I type**, or **〰️ a path I draw** — draw the way the pen should go right over the page (lines, curves, letters, mazes). A green dot shows where each line starts. Children follow the dotted path and the app gives ⭐–⭐⭐⭐ for how closely they followed it.

## 🖍️ Drawing area on book pages
- New element **🖍️ Drawing area** (✏️ Hotspots → draw a box → Drawing area). Add what to draw (e.g. “Draw your family”). Children draw and colour inside that part of the page — fill, crayon, eraser, undo — and what is printed there stays as lines.

## 📤 Send to teacher
- Students can press **📤 Send to teacher** after tracing or drawing on a book page.
- Teachers see everything sent in the new **Book work** page (menu → Book work): the picture, the student, the book and page, and the stars. New work is marked **New**. Choose a class to see only that class.
- Open one to give **stars** and write a **comment** — the student sees the comment the next time they open that element. School admins see all book work of the school.

# What's new in Knowledge Gate 1.4.5

## ✍️ Handwriting tracing
- New activity **Handwriting tracing** (Games → New game, for publishers and teachers): type letters, numbers or words (English, Arabic, Urdu, Hindi…), choose the guide (dotted / light grey / outline), the letter style (rounded, print, joined) and how many times each is traced. Children trace with a finger, a stylus or the mouse on four writing lines; the app checks that they follow the letter (not scribbling around it), gives ⭐–⭐⭐⭐, and says the letter with the natural voice. Set it for a class like any game; stars go to their progress.
- **🖨 Print as a worksheet:** the same letters as a paper sheet — a model, then lighter and dotted copies on writing lines, with name and date.
- **On a book page:** new element **✍️ Tracing** (Add videos & elements → ✏️ Hotspots → draw a box). Put the box over letters printed in the book (e.g. dotted letters): children trace right on the page and the app checks their tracing against those printed letters. Or type letters to show your own dotted guide.

## 🎨 Colouring
- New activity **Colouring**: upload a picture — a **line drawing** is used as it is; a **photo** is turned into an outline automatically (slider: fewer / more lines). Add a task (e.g. “Colour the apple red”).
- Children colour with **🪣 tap to fill** (the lines stop the colour), **🖍️ crayon** (sizes), **🧽 eraser** and **↶ undo**, with a bright palette; finishing gives the stars.
- Put it in the book with a 🎮 Game element on a page.

# What's new in Knowledge Gate 1.4.4

## 👥 Groups of students in a class
- Classes & reports → a class → **Groups in this class → New group**: a name (e.g. “Reading group A”, “Needs support”, “Fast finishers”), a colour, a note, and the students. A student can be in several groups.
- Each group shows how it is doing next to the whole class: homework average, homework handed in, exam average, attendance and who was active this week.
- **Set work for a group:** when making homework, a quiz or a test, open “Assign to…” and tap the group's name.
- School admins see and manage the groups on the class page too.

## ⭐ Special students in the lesson plan
- Lesson planner → a plan → **Special students in this lesson**: add students one by one or a whole group, choose what each needs (extra help, reading support, language support, attention, gifted — needs challenge, seating, health, other) and write how you will support them. It is printed and saved to Word with the plan.

## 📊 Compare classes
- New menu item **Compare classes** (teachers and school admins): put sections side by side (e.g. KG1 A and KG1 B) or whole grades, on the same measures — students, homework average, homework handed in, exam average, attendance (30 days), active this week, pages read and stars per student. The best in each row is marked ⭐. Only class totals are shown, never student names.

# What's new in Knowledge Gate 1.4.3

## Flipbooks: like your FlipHTML5 books
- **Simple questions when you make a flipbook** (after choosing 📖 Make a flipbook): **How is the book read?** ➡️ Left to right / ⬅️ Right to left (Arabic, Urdu) · **Page shape** 📕 Portrait / 📒 Landscape · **First page** 📘 Cover alone / 📖 Pages in pairs. Change them later on the part (Readers see it as, Page layout, Reading direction).
- **Right-to-left books:** the cover is on the left, pages turn the other way, ⬅ goes forward (also the keyboard). “Automatic” finds Arabic/Urdu from the page text (for picture-only PDFs choose ⬅️ Right to left).
- **Only the small outer corner turns the page** (click or drag). Clicking anywhere else on the page — buttons, videos, pictures near the corners — no longer turns it. On phones a clear swipe still turns the page.
- **Faster page turn** (0.65 s), and the counter shows both open pages (e.g. 2–3 / 12).
- **Your own page-turn sound:** Super admin → AI assistant → 🔊 Page-turn sound → Upload (MP3, M4A or WAV). Until then the built-in paper sound is used.

## 📑 Make the index by hand (or with AI)
- Book packages → the part → **📑 Make the index**: all pages are shown; click a page and choose **📘 A unit starts here** or **📗 A lesson starts here**, type the title, Save. Each lesson ends where the next one starts; remove a mark with ✕. **✨ Find with AI** is there too. Works on published editions.

## 👁 Preview as student
- Book packages → the part → **👁 Preview as student** opens the book exactly as students see it (no editing tools).

# What's new in Knowledge Gate 1.4.2

## 📖 Flipbooks now turn like real paper (FlipHTML5 style)
- Pages **curl from the corner** as you drag them, with shadows and the next page showing on the back — click a corner, drag, swipe on phones, or use the arrows. The cover curls too.
- A dark book stage with the familiar **toolbar**: 🔲 **Thumbnails** (all pages, tap to jump), 🔍 **Zoom** (opens the page view), 🔊 **page-turn sound** (on/off, remembered), ⬅ ➡ with the page number, 🔎 **Search** the book's words, ▶ **Auto flip**, ⛶ **Full screen**.
- Two pages side by side on computers and tablets (following your **Page layout**: cover first / pairs / one page), one page on phones. Videos, pictures and other elements on the pages work inside the book.
- While you add elements (✏️ Hotspots), and for books that mix portrait and landscape pages, the earlier flipbook view is used.

# What's new in Knowledge Gate 1.4.1

## 🗣️ Natural reading voice (Piper)
- **Super admin → AI assistant → 🗣️ Natural reading voice → Install.** Choose the voices (English: Lessac, Amy, Ryan or Alba; Arabic: Kareem; Hindi: Priyamvada or Pratham; French: Siwis). The platform downloads Piper (free, open source) and the voices, checks each file against its published checksum, and keeps them in the app's own “voice” folder (it stays after updates). About 26 MB for Piper and 65 MB per voice.
- Then **🔊 Read aloud** in the reader (both pages in the flipbook), **Owl's “Read to me”** and the **words on page elements** are read with a human-like voice made on your server. Each page is made once and kept, so the next child hears it at once.
- Choose the voice for each language, the **speed** (slower is good for small children), **▶ Hear it** to try, or switch it off.
- Languages without a natural voice (Urdu — Piper has no Urdu voice yet) use the device's voice; the device's most natural voice (“Natural”/“Neural” voices on Chrome, Edge and Android) is now chosen automatically.
- Works without internet once installed; the server needs Linux (x64), as cPanel servers are. On a VPS, `PIPER_CMD` can point to a Piper installed with pip.

# What's new in Knowledge Gate 1.4.0

## 📖 Make a flipbook from your PDF — with your own videos and elements
- When you upload a book PDF (Book packages → the part → **Upload PDF**), you are asked: **📖 Make a flipbook** or **📄 Keep as a simple PDF**. You can change it any time with **Readers see it as: 📖 Flipbook | 📄 PDF pages**.
- **Flipbook:** pages turn like a real book — the cover alone, then two pages side by side with a turning page; on phones one page at a time with swipe. Readers can switch to **📄 Pages** to zoom.
- **Add videos & elements** (opens the book; press **✏️ Hotspots** and drag on a page): **🎬 your own video (MP4)** or a YouTube/Vimeo link, **🔊 audio (MP3)** or words read aloud, **🖼️ pictures**, **🔗 links**, **🎮 games** and **💬 notes**.
- **Page layout** (Book packages → the part, when it is a flipbook): **📕 Cover first** (page 1 alone on the right, then 2–3, 4–5 — odd pages are right-hand pages, so inner margins meet in the middle), **📖 Pairs** (1–2, 3–4, for books whose page 1 is a left-hand page) or **📄 One page at a time**. **Landscape pages** (or PDF pages that already hold two book pages) are found automatically and always shown alone, full width — a book can mix portrait and landscape pages.
- Videos and pictures can be shown **on the page itself** (tick “Show on the page”), or as a tappable icon.
- Your files are protected like the book: only schools with this book can open them, they play inside the platform and cannot be downloaded. Big videos are sent in pieces, so they upload reliably.
- Works with everything else: Ask Owl and Read to Owl (with “Which page?” when two pages are open), OCR, automatic contents, bookmarks, reading progress and “Visible to”.
- Your FlipHTML5 flipbooks keep working as before.

# What's new in Knowledge Gate 1.3.42

- **AI service details only for admins.** Teachers no longer see which AI service or model is used (the page shows **✨ AI ready**), nor notes such as “The main AI did not answer, so this draft was made by the backup AI”. When the AI cannot be reached, teachers see a plain message: “The AI is not available right now… try again in a few minutes”.
- The **super admin** (and publisher staff) and **school admins** still see everything: the model, backups and the technical reasons — on the AI assistant pages and in the AI usage records.

# What's new in Knowledge Gate 1.3.41

- **Two pages open side by side?** Owl's panel now shows **“Which page? Page 4 | Page 5”**. The student taps one, and Explain, Quiz me, questions and Read to Owl use **only that page** (read with OCR if it is a picture page). With one page open, Owl simply uses that page — there is nothing to type or choose.

# What's new in Knowledge Gate 1.3.40

## 🎤 Read to Owl — students check their own reading
- In **Ask Owl**, the student taps **🎤 Read to Owl** and reads the open page aloud, then taps **I finished reading**.
- Owl compares what it heard with the words on that page and answers kindly: **score**, how many words were read right, and which words to practise. The page's words are shown **green (read right)** and **red (missed or not clear)**.
- Reading language: English, Arabic, Urdu, Hindi or French (remembered on the device). Picture pages are read with OCR first.
- Teachers and school admins see every reading check in **Ask Owl → Questions and reading checks**, with the score.
- Listening uses the browser's own speech recognition (Chrome, Edge, Android, and Safari on iPhone/iPad/Mac). Firefox cannot listen.

## 📑 Contents found automatically from the pages
- When a book PDF or flipbook is added and its pages have been read, the platform finds **where each unit and lesson begins** — from headings such as “Unit 2”, “Lesson 3”, “الوحدة ٢”, “سبق ۳”, “पाठ 4”, and with the AI when one is connected.
- A part that has **no units yet gets them automatically**, with each lesson's page range, and every page is linked to its lesson.
- A part that already has units shows them in **📑 Contents from the pages** (Book packages → the part). **Add to contents** adds only what is missing and fills empty page numbers — it never changes what you entered. Works on published editions too. **Find again** runs it again at any time.

# What's new in Knowledge Gate 1.3.39

- **Ask Owl 🦉 follows the open flipbook page by itself.** The “I am on page” box is gone. When a student turns a page in a flipbook, Owl's panel shows **📖 Page N** for that page (or **Page N–M** when two pages are shown side by side).
- **Only the open page.** Explain, Quiz me and questions use **only the page(s) the student has open** — not the pages around it and not other parts of the book. If the page has no text yet (a picture page), it is read with OCR at that moment and kept.
- If a flipbook does not tell which page is open, Owl says “Turn to a page in your book, then ask Owl.”

# What's new in Knowledge Gate 1.3.38

- **Clear message when the server takes too long.** If the hosting stops a slow request (for example the first time the AI reads flipbook pages with OCR), teachers now see “The server took too long to answer… try again in a minute” instead of “Unexpected token '<' … is not valid JSON”. The second try is usually quick, because the pages are already read.

# What's new in Knowledge Gate 1.3.37

- **Ask Owl 🦉 works in flipbooks.** Books that only have a flipbook (no PDF) now show the **Ask Owl** button too. In a flipbook the student sets **“I am on page …”** in Owl's panel (− / + or type the number), then taps **Explain this page**, **Quiz me** or asks a question.
- **Owl reads pages without text automatically.** The first time a student asks about a flipbook picture or a scanned page, the page is read with OCR (text recognition) and kept, so Owl can explain it. This needs OCR installed (Super admin → AI assistant → OCR).
- **“Continue reading” fixed:** a student's home page no longer links to a book whose licence has ended or moved (it showed “You do not hold a licence for this book”). It now shows the last book they can still open.

# What's new in Knowledge Gate 1.3.36

- **Clear messages when an upload fails:** “no free disk space left” when the server or hosting quota is full, and “the upload stopped before the whole file arrived” when the connection drops. Before, both showed “Unexpected server error”.
- **Super admin → Updates → 💾 Disk space** shows the free space and what the platform keeps: database backups, previous version, temporary files, logs, OCR and your files. **Free up space** keeps the 2 newest backups, deletes old temporary files, and can optionally remove the previous version. Your books and data are never touched.

# What's new in Knowledge Gate 1.3.35

## AI: main + backups (e.g. Ollama first, then Gemini)
- **Super admin → AI assistant → 🔁 Backup AI.** Under the main AI (for example your own **Ollama**), add up to **3 backups** (Gemini, Groq, OpenRouter…). Each is tested before it is saved.
- Every request goes to the main AI first. If it does not answer (computer switched off, tunnel closed, free daily limit used up), the **next one answers automatically**. A service that just failed is skipped for 2 minutes, so teachers do not wait for it. Offline drafts remain the last step.
- When a backup made a draft, the teacher sees “The main AI did not answer, so this draft was made by the backup AI (…)”. Ask Owl and the teachers' chat use the same order.

## Schools can register themselves
- The **login page** has **“Register your school”**. The school fills in its details (name, city, address, phone, email, number of students, curriculum) and its **admin** (name, email, mobile, login ID, password), with an optional message.
- The school gets its **school code** at once (made from its name, e.g. GMS72), but it **cannot sign in until you approve it**. Trying shows “waiting for approval”.
- You get a **notification** (and an email copy when email is set up). **Schools → School registrations** lists the waiting schools with all their details: **Approve** (they can sign in) or **Reject** (with an optional reason).
- **Registration page open** turns the button on the login page on or off.
- Protection: at most 5 registrations per hour from one address, and a hidden field that catches spam robots.

# What's new in Knowledge Gate 1.3.34

## Install OCR from the platform
- **Super admin → AI assistant → OCR → Install OCR.** Choose the languages (English, French, German, Arabic, Urdu are ticked; Spanish, Hindi, Italian, Turkish, Persian can be added) and press **Install OCR**. No root, SSH or hosting support needed.
- The platform downloads the official **micromamba** package tool, checks it against its published SHA-256 (a mismatch stops the installation), and installs **Tesseract OCR and Poppler** from **conda-forge**, plus the language packs, into the app's own **ocr** folder (about 150–300 MB). It takes 3–10 minutes, with progress and a log on the page. The folder stays after platform updates.
- When it finishes, the platform uses it at once: scanned and flipbook pages are read automatically.
- If the server already has OCR, **Add more languages…** installs the platform's own copy with the chosen languages. **Install again** changes the languages; **Remove** deletes it.
- Linux servers only (as cPanel is). The server must be allowed to download from github.com, conda.anaconda.org and raw.githubusercontent.com.

# What's new in Knowledge Gate 1.3.33

## Automatic OCR
- When a teacher chooses book pages that have **no text yet** (scanned pages, pictures, or a book that was never read), the platform now **reads those pages with OCR right away** and then makes the draft. The draft notes “… pages were read automatically with OCR”. The text is saved, so the next time it is instant. The same applies to the assignment builder's page-question maker.
- If the chosen pages still have no words (pictures only), the message says so and suggests other pages or notes.
- **OCR languages are automatic:** every language installed on the server is used, with English, French, German, Arabic and Urdu first (up to 6 at once). To add a language, the host installs it (e.g. tesseract-ocr-fra, -deu, -ara); no setting is needed. `OCR_LANGS` can still fix a list.
- **Super admin → AI assistant** shows whether OCR is installed and which languages it reads. When OCR is missing, it says exactly what to ask the hosting company to install.

# What's new in Knowledge Gate 1.3.32

## AI from flipbook pages too
- Book parts that have only an **HTML5 flipbook** (no PDF) now work with the AI. The platform finds the flipbook's **page pictures** (as made by FlipHTML5, Flip PDF, FlipBuilder and similar makers) and **reads their text** (OCR).
- **Teacher → AI assistant → 📚 From my book → 📄 Book pages**: choose the **book** (e.g. KG English), then the **part** (e.g. “Student Book 2 — flipbook”), then the **pages**, typed (1-5, 10-15) or clicked in the page strip with a **large preview**. Then make the lesson plan, homework, worksheet, questions or assessment from those pages.
- The **assignment builder's page-question maker** also shows flipbook pages.
- **Publisher:** the reading starts **automatically after uploading** a flipbook to a part without a PDF. The part shows its status, with a **“Read pages for AI” / “Read again”** button.
- Limits: reading pictures needs **OCR (tesseract)** on the server, the same as for scanned PDFs. **SWF/CD flipbooks** have no page pictures and cannot be read; upload the PDF of those parts. When a part has both a PDF and a flipbook, the PDF is used (more exact text).

# What's new in Knowledge Gate 1.3.31

## AI from chosen book pages
- **Teacher → AI assistant → 📚 From my book → 📄 Book pages.** Choose the book and the part, then the pages:
  - type them (**1-5, 10-15, 20**), or
  - click the **page thumbnails** in the strip (from page 1). **Shift+click** chooses every page in between.
- A **large preview** shows the page you click, with Previous / Next and “Choose this page”. Up to 30 pages at a time.
- The lesson plan, homework, worksheet or questions are made **from exactly those pages**. Each part cites its page numbers, and “Book pages used” lists them.
- **📘 A lesson** works as before.

# What's new in Knowledge Gate 1.3.30

- **AI errors show the service's own reason** (“It said: …”). A refused key (401) is now told apart from **refused access (403)**. A 403 is often not the key at all: the service blocks the server's country or host, or the model needs its terms accepted in the service's console.
- **Save and use tests the service first.** A service that does not answer is not switched on, so teachers are never left with a broken AI. The same applies to a school's own AI.
- **Teachers always get a draft.** If the AI service fails (busy, refused, limit used up), the assistant makes an offline draft from the lesson data and says why at the top, instead of showing only an error.

# What's new in Knowledge Gate 1.3.29

- **Choosing the AI model is easier.** AI services (Groq especially) retire and rename models from time to time.
  - **Show available models** lists the models your key can use; pick one from the list.
  - When **Test connection** finds the model unknown, it shows the chat models your key can use as buttons. Click one and Test again.
- The card you selected is shown above the fields (“Selected: Groq (free plan)”), and error messages name the service that answered.

# What's new in Knowledge Gate 1.3.28

## 🛡️ Safety check for students: Llama Prompt Guard 2
- **Super admin → AI assistant → Safety check for students.** It uses `meta-llama/llama-prompt-guard-2-86m`, which is free on Groq.
- Every question a student types into **Ask Owl** is scored first. Trick questions (“ignore your rules”, “you are now…”) are **blocked before they reach the AI**: Owl answers “I only help with your book” and the question is **flagged** in the teachers' Ask Owl log.
- Paste a free Groq key (if your main AI is Groq, its key is used automatically) and press **Test**. It scores a normal and a trick question so you can see it working; then **Switch on**. Block level 0.5 is recommended.
- If the check service is busy or unreachable, Owl still answers with its other safety rules, so students are never stuck.
- Prompt Guard is a safety checker, not a chat model, so it cannot be the main AI model.

# What's new in Knowledge Gate 1.3.27

## AI per school, with billing
- **Super admin → AI assistant → AI for schools & billing**: one row per school, showing its AI setting, requests this month (with a bar towards the limit) and monthly fee. **Edit** a school to choose:
  - **✨ Uses your AI**: the AI you connected above.
  - **🔑 School's own AI**: the school admin connects the school's own AI key (free plans available). Until they do, your AI is used.
  - **⛔ AI off**: no AI for that school. The free page-question maker and offline drafts still work.
  - **AI requests per month** (empty = default; for “own AI”, empty = unlimited), **monthly AI fee** in your currency, and a **billing note**.
- The total of AI fees for the month is shown, and **Billing CSV** downloads all schools with requests, limits and fees.
- Changes reach the school within a minute and are recorded in the Audit Log.

## School admins: AI page
- **School admin → AI** shows the school's AI setting, requests this month and the model in use.
- When the publisher allows **School's own AI**, the school admin connects its own service here: Gemini, Groq or OpenRouter (free keys), its own server, or another service. **Test connection**, then **Save and use**. The key is encrypted and never shown again.

# What's new in Knowledge Gate 1.3.26

## Free AI — connect it yourself
- **Super admin → AI assistant → Connect an AI service.** Choose **Google Gemini**, **Groq** or **OpenRouter** (all have free plans: get a free API key on their website and paste it), your **own server** (Ollama / LM Studio), or any OpenAI-compatible service.
- **Test connection** first, then **Save and use**. The key is stored encrypted and never shown again, only its last 4 characters. **Disconnect** goes back to offline drafts. No server settings needed.
- Free plans have daily limits, and Google may use free-plan requests to improve its products. Book text and the question are sent; the platform adds no names or logins.

## AI for teachers: anything for teaching
- **Teacher → AI assistant → 💬 Ask AI anything**: research a topic, make a question paper with answer key, plan a lesson, write rubrics, report comments or a note to parents. Not limited to the book; you can add a book so the AI also uses its pages. Answers can be copied or printed / saved as PDF.
- **📚 From my book** is the existing tool (lesson plans, homework, worksheets, questions from the book pages).

## AI for students: only their book, never their homework
- **Ask Owl** answers **only from the student's book**. Questions about anything else get “I can only help with this book.”
- Owl **does not do homework**. Requests like “do my homework” or “give me the answers”, and questions **copied from homework or tests set for that student**, get a kind refusal with an offer to explain the page instead. These requests never reach the AI service, and teachers can see them in the Ask Owl log.
- Students cannot use the teachers' AI.

## School admins can undo a book given by mistake
- **Book licences → open a licence → Undo** next to a student, within **7 days** of giving the book. The student loses access at once (homework and marks are kept) and the seat is free for the right student.
- After 7 days a student seat still moves only by **Transfer** with publisher approval. Teacher seats can be released at any time, as before.

# What's new in Knowledge Gate 1.3.25

## Edit products
- **Products & Bundles → open a product → Edit details**: change the **name, product code (SKU), curriculum/grade and description** at any time.
- **Books and price**:
  - **Not sold yet** (no school has ordered it): change the books and the price **directly** on the active version and press **Save changes**.
  - **Already sold**: the sold version stays as it is, so schools keep exactly what they bought. Click **Change books or price** to make a new version, edit it, then **Activate** it. New orders use the new version.
- The version header now says **“sold — frozen”** only when a version has really been sold.

# What's new in Knowledge Gate 1.3.24

- **Checklist marking grid tidied up.** Area names (Listening, Speaking…) are now a heading row spanning their skills. Every skill column has the same width with its name at the top. The “All ✅ 🔸 ⭕” buttons line up in one row. Student names and comments have fixed widths, so rows line up.

# What's new in Knowledge Gate 1.3.23

## Checklists for student evaluation
- New **Checklists** page for teachers and school admins. Evaluate a class **skill by skill**.
- **New checklist** offers three starting points, and you can change every line:
  - 📋 **Ready-made lists**: Language & literacy, Early maths, Physical & motor skills, Personal/social/emotional, Learning habits (primary).
  - 📖 **A unit of your book**: lines come from its lessons and learning objectives.
  - ✏️ **Your own skills**: one per line; write “Reading: Knows the letter sounds” to group lines by area.
- Choose the **scale**: ✅ Achieved · 🔸 Developing · ⭕ Not yet, or 4 levels (⭐ Excellent … ⭕ Needs help), or Yes / No.
- **Marking grid**: one row per student, one column per skill. Tap a box to change it. The buttons under a skill mark the whole class at once, so you only change the exceptions. Add a comment per student, then **Save**.
- **Print**: one A4 **report per student** (school logo, levels, totals, teacher's comment, signatures; Download PDF too) or a landscape **class sheet**. Also **Excel/CSV**.
- **Share with students & parents**: students see their checklists under **⭐ My Stars → ✅ My skills**, and parents see them on their child's page (with Print). Nothing is shown before you share.

# What's new in Knowledge Gate 1.3.22

## Switch a book off for one school, or remove it
- **Schools → open a school → Books** (new first tab) lists every book the school has, with its licence date and how many users have it.
- **Switch off** closes the book for that school for now (for example, payment pending). **Remove** takes it away from the school and moves it to “Removed from this school”. You can add a reason for your records.
- Either way the book closes at once for the school admin, teachers and students of that school only. Other schools are not affected, and homework, marks and notes are kept.
- **Switch on** / **Give back** opens it again. Every change is in the Audit Log.
- Only the super admin (publisher admin) can do this; sales and editors can see the list.

# What's new in Knowledge Gate 1.3.21

## Privacy for book parts, units and lessons: “Visible to”
- In the book builder, every **part** (student book, teacher guide, posters, calendar, flashcards, CD, app…), **unit** and **lesson** now has **Visible to: 👥 Everyone · 👩‍🏫 Teachers only · 🎒 Students only**. Click one; it is saved at once and also works on published editions.
- **Teachers only** hides it from students; **Students only** hides it from teachers. Hidden items disappear from the contents, and their pages, flipbook/CD, app, resources and AI answers (Ask Owl, the teacher AI) are blocked on the server too, not just hidden from view.
- The structure list shows a small **Teachers only / Students only** tag on anything not shown to everyone.
- The publisher and school admins always see everything.
- **Teacher guides and teacher cards are now “Teachers only”** (existing ones too). Before, students could open them. Change it per part if you want.
- Resources marked **“Students only”** are now really hidden from teachers too (before, teachers still saw them).
- Note: hiding a unit or lesson hides it from the contents and its resources. Its pages stay inside the part's PDF. To hide pages completely, upload them as a separate part and hide that part.

# What's new in Knowledge Gate 1.3.20

## Delete books and products
- **Book Packages → open a book → Delete**: removes the book with all its editions, parts, pages and resources (after you confirm).
- **Products & Bundles → open a product → Delete**: removes the product and its versions. The books in it are not deleted.
- To protect schools' records, a book that schools hold licences for, or a product that was ordered or licensed, cannot be deleted. The message says why. Use **Archive** (or **Stop selling** for a product) to hide it instead. A book that is in a product can be deleted after that product is deleted.

# What's new in Knowledge Gate 1.3.19

## Big PDFs (teacher guides, books) open at once
- PDFs now open **part by part**: the first pages appear after a small download, and the rest of the file is fetched only when those pages are looked at. Before, the whole file (often 100–300 MB for a teacher guide) had to arrive before anything showed — on slow internet it looked like it never opened.
- Works for protected books too (each part is still encrypted and only readable inside the platform), in the reader, the whiteboard, the page-question maker and the resource viewer.

## PDFs are made smaller automatically
- After a PDF is uploaded (book pages or a resource), the server **compresses it in the background**: pictures are reduced to screen quality (200 dpi), text stays real text, and the file is arranged for fast opening on the web. In a test, a 42 MB guide became 9 MB. The original is replaced only if this saves at least 10%.
- This needs **Ghostscript** on the server (most cPanel servers have it; your host can install it). Without it, PDFs upload and open as before, just not compressed. Settings: `PDF_COMPRESS=0` turns it off, `PDF_COMPRESS_DPI` changes the picture quality, `GS_PATH` points to Ghostscript if it is not found.

## Big uploads do not stop half-way
- **Book PDFs** and **resources over 20 MB** are now sent in **small pieces**, like the mobile app: a dropped connection only re-sends one piece, and choosing the same file again after an interruption continues where it stopped.

# What's new in Knowledge Gate 1.3.18

- **PDF resources show every page** on phones and tablets (iPad / iPhone / Android). Before, only the first page appeared there, because all pages were drawn at once and those devices limit a page's drawing memory. Now only the pages near the screen are drawn (long PDFs open faster too), with a **Page x / n** counter.
- Checked: resources set to **“Visible to: Teachers only”** appear only in teacher accounts — students do not see them and cannot open them.

# What's new in Knowledge Gate 1.3.17

## Big mobile apps upload reliably
- The Android app (.apk) of a **Mobile App** part is now sent in **small pieces**, so apps of **hundreds of MB** (up to 2 GB) upload without being cut off by the hosting's time or size limits.
- A progress bar shows **how much is sent and the time left**. If the internet drops, pieces are **sent again automatically**; if the page was closed, **choose the same file again** and it continues where it stopped.

## Resources play inside the platform — only the publisher can download
- Teachers and students open every resource **inside the platform**: PDF, pictures, audio, video, HTML, and now also:
  - **PowerPoint (.pptx)** — slides with text, pictures and colours (a simplified preview; animations and charts are not shown);
  - **Word (.docx)** — headings, text, lists, tables and pictures;
  - **Flash (.swf)** — played with the built-in Flash player (SWF can now be uploaded as a resource).
- Old Office files (.ppt, .doc, .xls) cannot be shown in a browser — upload them as PPTX/DOCX or PDF.
- **Downloading** resources and book files is for the **super admin / publisher staff only** (a Download button in the viewer). Teachers and students cannot download, whatever the protection settings.
- Fixed: the Mobile App part of the book builder could crash while its details were loading.

# What's new in Knowledge Gate 1.3.16

## Download logins with passwords — whole school or one group
- Super admin → **Users** → a school → **Download whole school logins (with passwords)**, or **Download teachers / students / … logins**. Inside, choose **Whole school, School admins, Teachers, Students or Parents**. School admins have the same window for their own school.
- The list, the **Excel/CSV file** and the **Print / PDF** (grouped by school admins, teachers, students, parents) show the **login ID and password** for each person.
- Passwords given out by an admin (new accounts, Excel imports, resets, parents) are now kept **encrypted** so they can be downloaded again. When someone **chooses their own password**, it is no longer readable (shown as “not on file”).
- **Accounts made before this update** show “not on file”: press **New passwords for the N without one** — only those people get a new password, and it then appears in the list. Teachers and school admins choose their own password at their next sign-in.

# What's new in Knowledge Gate 1.3.15

## Questions from any book page — free and unlimited
- In an assessment, **Ask AI for questions → 📖 From a book page — free**: choose the page number, **see the page**, choose the kinds of question (fill in the blank, multiple choice, true/false, short answer) and press **Make questions**. **Make new questions** gives a different set.
- Made by the platform's **built-in question maker** from the words on that page: no outside AI service, no key, **no limits, no cost**. Picture pages with single words get letter and spelling questions.
- **Link the page to the assignment:** students see **📖 Open page 12 of the book** on their homework, which opens the book at that page.
- Pages that are only pictures (no text in the PDF) cannot give questions automatically — the preview still helps you write them.

## Print preview with Back, Print and Download PDF
- Every print (assessment sheets, answer keys, exam papers, result sheets, report cards, certificates, invoices, login cards, lesson plans) now opens **inside the app** with **← Back**, **🖨 Print** and **⬇ Download PDF** (a real PDF file, no print dialog needed). The phone's back button closes it too.

## Book protection: fewer interruptions
- The “protected” cover now appears only for **screenshot keys** (Print Screen, Win+Shift+S, ⌘+Shift+3/4/5) and while the student is in **another app or tab** — and it disappears by itself when they come back.

# What's new in Knowledge Gate 1.3.14

- **← Back button** at the top of every page in all portals (super admin, school, teacher, student, parent) — useful in the installed app, which has no browser back button. It goes to the previous page, or to the portal's home.
- **Screenshots hidden:** on book pages, flipbooks and CDs the book is covered when **Print Screen**, **Win+Shift+S** (Windows) or **⌘+Shift+3/4/5** (Mac) is pressed, when the pointer leaves the window, or when the reader switches to another tab or app. (No website can block every screenshot or a phone camera; the reader's name under the logo makes copies traceable.)

# What's new in Knowledge Gate 1.3.13

## Fixed: flipbooks and CDs showing only “protected”
- For teachers and students, flipbooks and CDs could appear empty (only the faint watermark). They now fill the reading area and work normally, and clicking inside the book no longer hides it.

## Links only work for the person who is signed in
- Every link to a book page, flipbook, CD, PDF or resource belongs to the signed-in person. Copied into **another browser, a private window or another device**, it opens the **login page** instead of the book; another person's account cannot use it either.
- The mobile-app QR download stays open, so phones can install the app.

## CDs and flipbooks unit by unit
- In Book Packages → a part → **CD units / Flipbook units**: **Add unit** (give it a name, e.g. “Unit 1: Letters”, and choose its .swf or .zip), or **Add several units at once** (each file becomes a unit, named from the file).
- Rename, reorder (↑ ↓), preview, replace the file of one unit, or remove it — the other units stay as they are.
- Students and teachers pick the unit from a list at the top of the reader.

# What's new in Knowledge Gate 1.3.12

- **Knowledge Gate Publishing logo** is now the built-in **app icon** (phones, tablets, computers) and the **browser-tab icon (favicon)**.
- An app icon made under Super admin → Branding still replaces it, and the browser-tab icon follows it.

# What's new in Knowledge Gate 1.3.11

- The **Install app** window now opens centred over the whole page (before, it was cut off inside the top bar).

# What's new in Knowledge Gate 1.3.10

## Install and save books on any device
- **Phone, tablet or computer:** the **📲 Install app** window now gives the right steps for each device — Android, iPhone, iPad, Windows / Mac in Chrome or Edge (opens from the desktop, Start menu or Dock), and Safari on a Mac (File → Add to Dock).
- **Save my books on this phone / tablet / computer:** students, teachers and school admins can keep their books on every device they use; each device keeps its own encrypted copy that opens without internet.

# What's new in Knowledge Gate 1.3.9

## Install the platform as an app, with your logo
- **📲 Install app** button at the top of every portal (super admin, school, teacher, student, parent) and on the sign-in page.
  - **Android and computers (Chrome / Edge):** one tap on **Install now**.
  - **iPhone / iPad:** the window shows the 3 steps (Safari → Share → Add to Home Screen).
- **Your logo is the app icon:** Super admin → **Branding** → upload your logo, and the home-screen icon is made from it automatically (choose the icon's background colour, or press **Make it again from the logo**). The app also carries your **name** and **main colour**.
- **Save my books on this phone:** in the install window, students and teachers press **Save my books**. All their books are kept on the device — **still encrypted** — and open **without internet**, together with the screens needed to read them. Signing out removes them from the device.

# What's new in Knowledge Gate 1.3.8

## Stronger book protection
- **One logo instead of many names:** each book page shows **your logo once, faintly, in the centre**, with the reader's name and school in small letters under it (so a photo of the screen can still be traced). Upload your logo under Super admin → Branding.
- **Encrypted books:** book PDFs are now sent **encrypted** with a one-time key that only the platform's reader receives. A copied link, or a file saved from the browser, cannot be opened in any PDF program. Books saved for offline reading also stay encrypted on the device.
- **Hidden when you leave:** the book is covered as soon as the reader switches to another tab, window or app (or presses Print Screen), until they click to continue.
- **No printing, downloading, right-click, copying, saving or developer tools (F12)** on book pages, flipbooks, CDs and resources.
- Publisher staff still see and download the original files.
- Note: no website can completely stop a phone camera or every screenshot tool; the name under the logo is there for that case.

# What's new in Knowledge Gate 1.3.7

## Easier whiteboard
- **Big labelled tools:** Pen, Marker, **Line, Arrow, Box, Circle** (with Fill), Text and Eraser; 8 colours; Thin / Medium / Thick / Huge.
- **Undo and Redo**, and **Clear** clears only the page you are on.
- **Pages keep their writing:** turn to the next book page and back, and your notes are still there. On a blank board press **New page**.
- **Paper for blank pages:** dots, squares, lines, or **Handwriting** (four-line KG paper).
- On a book board, **⬜ Blank page** gives you space to explain; **📖 Back to the book** returns to your page.
- **Full screen** for the projector or smart board (students can use full screen too).
- **Keyboard shortcuts:** P pen · M marker · L line · A arrow · B box · C circle · T text · E eraser · 1–8 colours · Ctrl+Z / Ctrl+Y · ← → pages · N new page · F full screen.
- **Who is watching:** the teacher sees how many students of the class have the board open.

## Your own email (Mail → My email account)
- Teachers, school admins, the super admin, editors and sales can **connect their own email address** (school or company domain on cPanel, Gmail, Outlook / Microsoft 365, Zoho, or any other mail server). The login is checked before saving; the password is stored encrypted.
- **My email** tab: read the email you receive, search it, and **reply from your own address**. **Write email** sends to any outside address.
- New mail can also go to **outside email addresses**, and email copies go out from your own address.
- Gmail and Outlook need an **app password** (the setup window explains where to get it).

## Email campaigns (Mail → Campaigns)
- Send one email to many people: choose **groups** (classes, parents, teachers, all school admins…) and/or **paste addresses** or load a CSV.
- Personalise with **{name}**, **{first_name}** and **{email}**.
- Choose the **speed**, e.g. **50 emails every 10 minutes**, and **start now or at a set date and time**. The window shows how long it will take.
- Watch the progress: sent, waiting, failed, next batch time, and the status of every address. **Pause, resume or cancel** at any time. If the mail server refuses a whole batch, the campaign pauses itself and tells you why.

## Exam results and assessment marking for teachers
- Exams have a **pass mark** (40% unless you change it). The **Results** tab shows marks, %, grade, **Pass / Fail / Absent** and position, with totals.
- **Print result sheet** and **Save (Excel / CSV)**.
- Assessments: **Mark next** goes straight to the next student; results show %, grade and pass/fail and can be printed or saved.

## Download logins (school admin and super admin)
- **Download logins** for students or teachers (one class or everyone): a list of login IDs, or **new passwords with printable login cards**.

## Student progress graph
- Click a student in your class: a **graph across Term 1, Term 2, Term 3 and Final**, built automatically from exams (60%) and homework (40%), with class position, reading days and attendance. The teacher can **adjust a term's score** and add a comment.

## The school's own name and logo on prints
- School admin → Overview → **Edit**: change the **school name, email, phone, address** and upload the **school logo**.
- Everything printed from a school account (result sheets, report cards, certificates, exam papers, assessment sheets, login cards) shows **the school's name and logo**.

## Book licences by grade
- When you give seats, the **students of the book's grade come first** (e.g. a KG book shows KG students), with each student's class.
- **Use for other grades:** if your school uses a book in another grade too (e.g. a KG book in KG2), tick that grade; those students then show first as well.

## Wording
- “Pupil” is now **“Student”** everywhere.

# What's new in Knowledge Gate 1.3.6

## Mail for everyone, meeting invitations and email copies
- Every portal has a **Mail** page (Inbox, Sent, Archived). Super admin, sales, school admins and teachers can **write to people or whole groups**:
  - **Super admin / publisher:** publisher team, all school admins, all teachers, or the admins / teachers of one school.
  - **School admin:** all staff, all teachers, all students, all parents, one class's students or parents, or **our publisher**.
  - **Teacher:** the school office, other teachers, and the students or parents of their own classes.
  - Students and parents get **Mail from school** and can **reply**.
- **Meeting invitations:** tick “This is a meeting invitation”, set the date, time, place or online link and send — e.g. to all teachers in one click. People answer **Going / Maybe / Not going**; you see the answers and **who has read it**.
- **Email copies:** Super admin → **Email settings**: connect one mailbox (e.g. from cPanel → Email Accounts: server mail.yourdomain.com, port 465, the mailbox and its password) and press **Send test**. Then everyone who has an email address also gets mail and meeting invitations by email (with a calendar invite), and — if ticked — copies of notifications (homework, results, messages, announcements) to students, parents and teachers.

## Voice messages and student chat
- In **Messages**, press the 🎤 microphone to record a **voice message**, press ■ to send. Everyone can play it in the chat.
- **Students can now chat** with their own teachers and the school office (text or voice) from the 💬 button on their home page; teachers can start a chat with a student. The school admin can still read every conversation.

## Read aloud homework
- New question type **Read aloud 🎤** in Assessments: e.g. “Read page 12 aloud”. The student taps **Tap to start reading**, reads, listens back, and hands in. The teacher **listens in the marking window** and gives the points.
- Recordings stay inside the school; only the student, their teachers, their parents and the school admin can play them. Erasing a student's data also deletes their recordings and mail.

# What's new in Knowledge Gate 1.3.5

## Live whiteboard (Teacher → Whiteboard)
- **Start a whiteboard** for a class on a **blank board** or on **a page of your book** (also from the book reader: the new whiteboard button teaches the page you are on).
- Write with the **pen**, **highlighter**, **text** and **eraser**, in 7 colours and 4 sizes; **undo**, **clear** and **turn pages**.
- Students of the class see a **“Live whiteboard — Watch”** banner on their home page and follow everything you write within about a second. When you **End lesson**, they can still look at the board.
- Works on normal cPanel hosting (no extra server needed).

## Assessment sheets by topic, with AI help (Teacher → Assessments)
- Pick the **book and lesson** (the topic), then add questions yourself, from the question bank, or with **✨ Ask AI for questions** (choose how many, the level and the kind; tick the ones you want).
- **Print sheet** gives a branded A4 sheet with name, roll number and date lines; **Answer key** prints the answers. Or save and publish it to the class online.

## Checked and tidied
- Every page was checked for every role on a laptop and on a phone: no sideways scrolling, nothing cut off.
- On phones the book reader opens on the page (contents on the ☰ button); Sales figures fit; UAE phone examples everywhere.

# What's new in Knowledge Gate 1.3.4

## A colourful look for every portal, in calmer colours
- **Super admin and Sales** (publisher area) now have the colourful sidebar with coloured icons, in navy-indigo. The dashboard has a welcome banner, picture tiles and six quick buttons (Books, Products, Schools, Orders, Users, Games). The Sales page shows the revenue in a banner with the date range.
- **School admin** uses a teal theme, **Teacher** a soft violet one, so each portal is easy to recognise. All colours were toned down: still bright, but easier on the eyes.
- **Teacher:** floating doodles in the banner, a **My week** chart (lessons per day, today highlighted) and a **Tip of the day** sticky note with a new teaching idea every day.
- **Students:** softer colours for the big buttons and the banner, and a new **My star path** — stepping stones to the next level, with the owl standing where the child is now.

# What's new in Knowledge Gate 1.3.3

## Super admin → Users: every school's accounts, and "Log in as"
- A new **Users** page shows **one folder per school** (with how many school admins, teachers, students and parents it has).
- Open a folder to see its **School admins**, **Teachers**, **Students** and **Parents** (search by name, login ID or email).
- Click **Log in as admin / teacher / student / parent** to open the portal exactly as that person sees it — useful for support and for checking what a class sees.
- A yellow bar at the top shows whose account you are using, with **Back to …** to return to your own account. The visit ends by itself after 2 hours.
- Their password is never shown or changed (changing a password is blocked while you are signed in as them), and every "Log in as" is recorded in the **Audit Log**. Only the super admin can do this; suspended accounts and suspended schools cannot be opened.

# What's new in Knowledge Gate 1.3.2

- **More reliable updates on shared hosting.** Some hosts keep several copies of the app running and do not restart all of them after an update, so the Updates page could stay on "Restarting with the new version". Now every copy notices a newly installed version within about 20 seconds and restarts itself, the update confirms itself as soon as the new version runs, and a check that never reports back is resolved automatically (finished, or a clear message) instead of spinning.
- The Updates page keeps checking for the result even after you reload it, and after 3 minutes it tells you what to do (cPanel → Setup Node.js App → Restart).

# What's new in Knowledge Gate 1.3.1

Install with the full zip (`edubooks-lms-public_html.zip`) through **Super admin → Updates**. The database is updated automatically.

## Colourful teacher and school-admin portals
- **Teacher home:** a purple sidebar with coloured icons, a greeting banner with **today's lessons** (the current one highlighted, live lessons marked), tiles for students, work to mark, today's attendance and stars, six big buttons (Take register, Set homework, Plan a lesson, Ask the AI, Assign a game, Make an exam), colourful **class cards** (students, average, how many need help), a **To mark** list, **Students who need a little help** with a *Message parent* button, and **My books** on a shelf with a tip for the next lesson.
- **School admin home:** the same look, with today's registers, classes, licences ending soon, free student seats and quick buttons (Add students, Add teachers, Give books, Send a message, Timetable, Exams). Everything else in the school area also uses the new sidebar.

## Book parts: choose, rename, remove
- **New book:** tick only the parts the book has (how many Student Book parts, Homework Book, Teacher Guide, Flashcards, Teacher Cards, Danglers, CD, Mobile App).
- **Later:** in Book structure, hover a part to **rename, move or remove** it, and use **Add part** for anything you left out. This also works on **published** editions (units, lessons and page ranges stay locked). Removing a part asks first and tells you what goes with it.
- **Only what you upload is shown:** teachers and students see a part only when it has something in it (pages, a flipbook or CD, the app, or resources). Empty parts stay hidden until you upload.

## Bulk add teachers and students (only the name is required)
- **Teachers → Bulk import (Excel)** and **Students → Bulk import (Excel)**: one person per row; only **Name** is required. Optional columns: **Designation**, **Email**, **Mobile**, **Login ID**, **Password** (students also: class, section and parent details). Download the template from the import window.
- Everyone without a login ID gets one made automatically, with a simple password; the logins (and printable QR cards) are shown once after the import.
- **Sign in with login ID or email:** on the sign-in page people type the school code, then their **login ID or their email** and password.
- **Add teachers / Add students** also has Designation (teachers) and Email fields, and the ✏️ button on each person edits name, designation, email and mobile.

# What's new in Knowledge Gate 1.3

## Company & currency (Super admin → Company & Currency)
- **Currency:** the main currency is now the **UAE dirham (AED)**, and amounts are also shown in **US dollars** (≈ USD) using your exchange rate (default: the official peg, 1 USD = 3.6725 AED). You can choose other currencies, or switch the second one off. Product prices are entered in the main currency; the old per-product “PKR” box is gone.
- **Tax:** VAT rate (5% by default), TRN and payment details (bank, IBAN) for invoices.
- **Company details:** legal name, licence number, address, phone, WhatsApp, email, website, about text and social links. They appear on the sign-in page (you can turn this off), on a new **Our publisher** page for schools and teachers, and on quotations and invoices.
- **Company documents:** upload your company profile, brochures, catalogues, price lists and certificates (PDF, Word, Excel, PowerPoint or images, up to 50 MB). For each one choose who sees it: everyone (also linked on the sign-in page), schools, or your staff only.
- **Region:** UAE calling code +971 (so 050 123 4567 becomes +971 50 123 4567 for WhatsApp/SMS) and the Dubai time zone.
- **Quotations and invoices:** on any order, **Print quotation** (draft orders) or **Print invoice** (confirmed orders) with your logo, company details, TRN, VAT and the total in AED and USD.
- **Book cover mockups:** in Book Packages, click the cover square of a book to upload its cover image (PNG, JPG or WebP). It is shown on the students' bookshelf, in the teachers' library and in your book list.
- **CD and Mobile App parts:** every new book gets a **CD** part (upload the CD's Flash `.swf` or a zip of the CD folder; it plays in the browser) and a **Mobile App** part (upload the Android `.apk` and/or add Google Play and App Store links). Students open the Mobile App part in the book and **scan a QR code** with their phone to install the app. For older books, add the parts with **Add component** while the edition is a draft.
- **Content protection (on by default):** students and parents — and, unless you turn it off, teachers — can only **view** book pages, flipbooks, CDs, flashcards and resources inside the platform: no downloading, no right-click, no copying, no printing. Each page carries a faint watermark with the reader's name and school, and the page is covered when Print Screen is pressed or the window loses focus. The mobile app is the only thing students can download. Settings: Company & Currency → Content protection. Note: no website can completely stop screenshots or a phone camera; the watermark makes copies traceable.
- **New student home:** a sky full of clouds and stars, levels from stars, three daily goals, a 3D "continue reading" book with the real cover, and wooden bookshelves.
- **Flipbooks:** besides `index.html`, a flipbook zip may now open from `start.html`, `default.html` or `main.html`, also inside a folder.

# Knowledge Gate 1.2.1

## Demo data you can load and remove
**Super admin → Demo data → Load demo data** fills your site with sample content to try every feature:
3 demo schools (codes **DEMO1**, **DEMO2**, **DEMO3**) with a school admin, teacher, students and a parent; 5 sample books marked “(Demo)”;
products, orders and licences; games; a class with homework, attendance, a timetable, an exam with results, messages, announcements and a live lesson; and a training course.
The page lists the demo sign-ins (for example school **DEMO1**, user **student1**, password **Student@123**).

When you are done, **Remove all demo data** (type REMOVE to confirm) deletes all of it in one go. Your real schools, books, users and settings are not touched.
If a real school has started using a demo item — for example ordered a demo product — nothing is removed and the page tells you which school, so you can fix that first.

# Knowledge Gate 1.2

Install with the full zip (`edubooks-lms-public_html.zip`) through **Super admin → Updates**. The database is updated automatically.

## Exams and question papers
- Teachers and school admins: **Exams → New exam**. Build the paper by typing questions (including long answers with writing lines), picking from the question bank, or **Make a paper for me** (picks questions by type and number, e.g. 10 multiple-choice + 5 short).
- **Print paper**, **Version B** (same questions in a different order) and **Answer key**, with your logo.
- **Marks & results**: type marks quickly (Enter moves to the next student), mark absentees, see the average. **Publish results** puts them on report cards and tells students and parents.

## Messages, announcements and live lessons
- **Parent messages**: parents write to their child's teachers and the school office from the parent portal (💬 Messages). Teachers and admins answer under **Messages**. The school admin can read every conversation (read only) for safeguarding. Students have no chat.
- **Announcements** to one class or the whole school, for students, parents or both. Can be pinned.
- **Live lessons**: paste a Zoom / Google Meet / Teams link and a time. Students and parents see a **Join** button from 10 minutes before. Timetable lessons can also carry an online link.

## Ask Owl — AI reading helper for students
- In the book reader, students tap **🦉 Ask Owl**: *Explain this page*, *Ask a question* or *Quiz me*.
- Owl only uses the book's own pages, uses simple words, gives no links, never asks for personal details, and sends unsafe topics to a trusted grown-up.
- **Off until the school admin turns it on** (School → Ask Owl), with a daily limit per student. Teachers see every question; flagged ones are marked for a gentle check-in.
- Works without an AI key (it shows the matching sentences from the book). With an AI key, answers count towards the school's monthly AI limit. To switch it off for all schools, set `AI_TUTOR=off` in `.env`.

# Knowledge Gate 1.1

Install with the **full** zip (`edubooks-lms-public_html.zip`) through **Super admin → Updates**. The small update zip is refused because new program libraries were added. The database is updated automatically.

## For the publisher
- **Branding** — your logo, name, tagline and main colour on the sign-in page, every portal, login cards, report cards and certificates (Publisher → Branding).
- **Sales** — revenue by month, city, product and school, plus follow-up lists: licences ending in 60 days, licences not renewed, schools using few of their seats, and demo schools (Publisher → Sales).
- **Usage Insights** — how actively each school reads, plays and hands in homework; most-read books and most-played games.
- **Teacher Training** — build short courses from YouTube/Vimeo videos, reading, links and quizzes. Teachers get a printable certificate; you see who finished.
- **Messages** — WhatsApp/SMS sending status and a test button.
- **Page hotspots** — open a book part in the reader (Book → part → ✏️ Hotspots), drag a box on the page and attach a note, read-aloud text, video, link or game. Children tap it while reading.
- **Three new games** — Spelling bee, Sentence builder and Listen & choose.

## For schools
- **Excel import** of students with their class, section and parent phone; **QR login cards** for printing.
- **Parent accounts and parent portal** — homework, marks, teacher comments, reading, attendance and the timetable for each child.
- **Attendance** — teachers take the register in a few taps; parents are told the same day when a child is absent. Monthly report with CSV.
- **Timetable** — bell times and a weekly plan for each class; teachers, students and parents see their own week. A teacher cannot be double-booked.
- **Report cards and certificates** — printable, branded, one A4 page per student, with grades, skills, attendance and a teacher's comment.
- **Insights** — which students need attention, which lessons and questions were hardest, how active each class is.
- **Data erasure** — remove a student's personal data on request.
- **Notifications** — the bell shows new homework, marks, events and licence reminders.

## For students and parents
- **Arabic** — the sign-in page, the student portal and the parent portal switch between English and Arabic (right-to-left).
- **Install as an app** — open the site on a phone or tablet and choose *Add to Home screen*.
- **Read without internet** — in a book, tap **⬇ Save offline**. Saved books open without a connection. Signing out removes them from the device.
