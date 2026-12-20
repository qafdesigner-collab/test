# Teacher Training (formerly Teacher Academy): completion report (version 1.6.0, updated for 1.6.1)

> **1.6.1:** Teacher Academy and the older Teacher Training are now one menu item, **Teacher Training** (`/teacher/training`, `/school/training`, `/admin/training`). The professional development courses below live there; the short platform courses are in the *Using the platform* / *Platform courses* tab. Old `/…/academy` links redirect. Ten built-in platform courses (`apps/api/src/training/builtin-courses.ts`) are installed once per publisher, published; deleted ones are not reinstalled (`training_builtins`). Set `TRAINING_AUTO_INSTALL=off` to skip.

## What was built

### Course library
15 built-in courses with 118 modules, 354 lessons and 459 questions.

| Level | Code | Course | Modules | Hours |
|---|---|---|---|---|
| 1 Essential | ETT-101 | Foundations of Effective Teaching | 8 | 12 |
| 1 Essential | ETT-102 | Classroom Management and Positive Behaviour | 8 | 12 |
| 1 Essential | ETT-103 | Lesson Planning and Curriculum Delivery | 8 | 12 |
| 1 Essential | ETT-104 | Assessment for Learning and Effective Feedback | 8 | 12 |
| 1 Essential | ETT-105 | Safeguarding, Child Protection and Pupil Wellbeing | 8 | 10 |
| 1 Essential | ETT-106 | Inclusive Education and Differentiation | 8 | 12 |
| 2 Specialist | STT-201 | Early Years Teaching and Play-Based Learning | 8 | 14 |
| 2 Specialist | STT-202 | Literacy and Language Across the Curriculum | 8 | 14 |
| 2 Specialist | STT-203 | Supporting Learners with Additional Needs | 8 | 14 |
| 2 Specialist | STT-204 | Digital Learning and Educational Technology | 8 | 12 |
| 2 Specialist | STT-205 | Student Wellbeing, Communication and Parent Partnerships | 7 | 10 |
| 3 Leadership | SLM-301 | Instructional Leadership and Coaching | 8 | 16 |
| 3 Leadership | SLM-302 | Leading Teams and Departments | 8 | 14 |
| 3 Leadership | SLM-303 | School Improvement, Data and Quality Assurance | 8 | 16 |
| 3 Leadership | SLM-304 | Strategic School Leadership and Governance | 7 | 14 |

**Every course has:**
- a description;
- learning outcomes, prerequisites and target audience;
- roles, stages and goals (used for recommendations);
- hours;
- a suggested mandatory flag;
- a practical assignment with a marking rubric;
- a final assessment of 7 questions, including one written answer.

**Every module has:**
- an introduction and learning objectives;
- three lessons, each with original reading, a classroom example and strategies to try;
- a case study, an activity and a printable worksheet;
- three reflective journal questions;
- a summary and a three-question quiz.

### Roles
| Who | What they can do |
|---|---|
| Teachers | Learn, and see recommendations for their role and goals. |
| Sales team | Same view as teachers, with no reports. |
| School admins | Manage courses for their school, assign them, mark work and see compliance. School admins do not take the courses themselves. |
| Publisher admin | Reviews and publishes the library. |
| Publisher editors | Edit the library. |

### Learning
- Courses can be taken in a set order or freely.
- Teachers resume where they stopped, and see their progress.
- Lessons can include reading, video, PDF or PowerPoint.
- Teachers can keep private notes and bookmarks, which only they can see.
- Practice tasks, a journal and course ratings are included.
- My portfolio can be downloaded as a CSV or PDF file.

### Assessment
- Question types: multiple choice, true/false, multiple answer, matching (with partial credit), scenario and written.
- The pass mark is 70% by default and can be changed.
- Marking is done on the server, and answer keys are never sent to the browser.
- A school admin marks written answers and assignments. Nobody can mark their own work.

### Certificates
- Each certificate shows the teacher's name, the course, the date, the hours, a unique number (`KGA-YYYY-XXXXXXXX`), a QR code, the school's branding and up to two signatures.
- Anyone can check a certificate on the public page at `/verify`.
- Publisher staff can withdraw a certificate.

### Dashboards and exports
- **Teacher dashboard:** assigned courses, courses in progress, completed courses, hours, certificates and a four-stage career pathway.
- **School dashboard:** mandatory-training compliance, broken down by department, teacher and course. Exports to Excel and PDF.
- **Publisher dashboard:** reports across schools, enrolment resets and certificate settings.

### Management
- Courses, modules, lessons and questions can all be created, edited, reordered and deleted.
- There is a question bank.
- A school admin can hide a library course or copy it to edit. Schools can also write their own courses.
- A built-in course can be removed. It stays removed through updates until it is restored.

### Local policies
Each school can add its own rules and contacts. A policy is published only when it has a source and has been marked as checked. Policies appear alongside the safeguarding and leadership courses.

### Safety
- The database changes add new tables only. Nothing existing is altered.
- Installing the courses is safe to repeat, and adds no duplicates.
- Row-level security keeps each school's data separate.
- All built-in content starts as a draft until it has been reviewed.

## How to roll it out
1. **Publisher admin:** open Teacher Training and read each course. Edit anything that does not fit your schools. Then press **Approve and publish**.
2. **Publisher admin:** under Certificates & settings, set the certificate wording and the signatures.
3. **Each school admin:** add Local policies (safeguarding contacts, reporting routes) and mark them as checked.
4. **Each school admin:** set teachers' roles and departments, then use **Assign suggested** or assign courses one by one.

## Limitations
- **The curriculum was written for this LMS.** No curriculum document was supplied, so the course text is original. It has not been reviewed by an outside expert, which is why it ships as drafts. Your academic team should review it before publishing.
- **No local laws or regulations.** The safeguarding, governance and recruitment courses give general principles only and tell staff to follow their school's policy. Local legal duties belong in Local policies.
- **No made-up statistics, research citations or outside links.** The two percentages in the courses are worked examples about reading data with care, not claims about the real world.
- **No videos.** Lessons are text. Editors can add a video link, a PDF or a PowerPoint to any lesson.
- **Certificates are not accredited.** They are the school's own records. They make no accreditation or CPD-hours claim from any outside body.
- **The Teacher Training screens are in English.** Course content can be written in any language, and Arabic content is shown right to left. The screens are not translated.
- **PDF export uses the browser.** It works through the browser's "Save as PDF" option. Excel export downloads a real .xlsx file.
- **No automatic reminders.** Due dates are shown, but no emails are sent when they are close.
