/**
 * The school service agreement under the laws of the United Arab Emirates. It is a template written for the
 * platform's real features (digital books, AI, chat, children's data); the publisher should have it reviewed
 * by a UAE lawyer. Placeholders are filled from Company settings, the agreement settings and the school.
 */
export const AGREEMENT_BASE_VERSION = 'UAE-1.0';

export const EMIRATES = ['Abu Dhabi', 'Dubai', 'Sharjah', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah'];

export type AgreementParties = {
  provider: string; providerAddress: string; providerLicence: string; providerEmail: string; product: string;
  school: string; schoolAddress: string; schoolEmail: string;
  emirate: string; courts: 'ONSHORE' | 'DIFC' | 'ADGM';
};

export type Section = { title: string; paragraphs: string[] };

const disputeText = (p: AgreementParties) => p.courts === 'DIFC'
  ? 'Any dispute that is not settled under clause 19.2 shall be finally decided by the Courts of the Dubai International Financial Centre (DIFC Courts), and the parties agree to their jurisdiction.'
  : p.courts === 'ADGM'
    ? 'Any dispute that is not settled under clause 19.2 shall be finally decided by the Courts of the Abu Dhabi Global Market (ADGM Courts), and the parties agree to their jurisdiction.'
    : `Any dispute that is not settled under clause 19.2 shall be decided by the competent courts of the Emirate of ${p.emirate}.`;

export function agreementSections(p: AgreementParties, extra = ''): Section[] {
  const S: Section[] = [
    { title: '1. Parties and purpose', paragraphs: [
      `This School Service Agreement (the “Agreement”) is made between ${p.provider}${p.providerLicence ? ` (trade licence / registration no. ${p.providerLicence})` : ''}${p.providerAddress ? `, of ${p.providerAddress}` : ''} (the “Provider”), and ${p.school}${p.schoolAddress ? `, of ${p.schoolAddress}` : ''} (the “School”).`,
      `The Provider makes the ${p.product} learning platform (the “Platform”) available to the School, its administrators, teachers, students and parents (the “Users”) on the terms below. The School accepts these terms through its authorised representative.`,
    ] },
    { title: '2. Definitions', paragraphs: [
      '“Personal Data”, “Processing”, “Controller”, “Processor” and “Data Subject” have the meanings given in Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data (the “PDPL”).',
      '“Child” means a person under eighteen (18) years of age, as in Federal Law No. 3 of 2016 on Child Rights (Wadeema’s Law). “Content” means the digital books, audio, video, games, questions and other learning materials supplied through the Platform. “School Data” means the information the School and its Users put into the Platform.',
    ] },
    { title: '3. The service', paragraphs: [
      'The Platform includes, as switched on for the School: digital books and resources, classes, attendance, homework, exams and reports, games and competitions, messages and chat, notifications, and AI-assisted tools (the “Services”).',
      'The Provider may improve, change or replace features from time to time, provided the main purpose of the Services is not materially reduced during a paid period.',
    ] },
    { title: '4. Term, licences and fees', paragraphs: [
      'This Agreement starts on the date it is accepted and continues while the School holds an active account or licence. Book licences, seats and periods are as set out in the School’s order, invoice or quotation, which form part of this Agreement.',
      'Fees are stated and paid in UAE Dirhams (AED) unless the order says otherwise, and are exclusive of Value Added Tax, which is added where required under Federal Decree-Law No. 8 of 2017 on Value Added Tax and its regulations. Invoices are payable within thirty (30) days of issue unless the order states otherwise.',
      'If an undisputed invoice is unpaid fifteen (15) days after a written reminder, the Provider may suspend access until payment is received. Fees paid are not refundable except as required by law or agreed in writing.',
    ] },
    { title: '5. The School’s responsibilities', paragraphs: [
      'The School shall: (a) appoint at least one administrator responsible for its account; (b) create accounts only for its own staff, enrolled students and their parents or legal guardians; (c) keep login details confidential and remove accounts of people who leave; (d) make sure the information it enters is accurate and lawful; and (e) supervise the use of the Platform by its students.',
      'The School is responsible for complying with the rules of its education regulator (for example the Ministry of Education, the Knowledge and Human Development Authority, the Abu Dhabi Department of Education and Knowledge or the Sharjah Private Education Authority, as applicable) in its use of the Platform.',
    ] },
    { title: '6. Personal data protection', paragraphs: [
      'For School Data, the School is the Controller and the Provider is the Processor. The Provider shall process School Data only to provide, secure, support and improve the Services and on the School’s documented instructions, as required by the PDPL. Where the School is in a free zone with its own data protection law (such as the DIFC or ADGM), that law applies in its place to the same effect.',
      'The School confirms that it has a lawful basis for the Personal Data it puts into the Platform, including, for Children, the consent of a parent or legal guardian where the law requires it, and that it has told Data Subjects how their data is used.',
      'The Provider shall: (a) apply appropriate technical and organisational security measures, including access controls, encryption in transit, separation of each school’s data and activity logs; (b) make sure its staff are bound by confidentiality; (c) notify the School without undue delay after becoming aware of a Personal Data breach affecting School Data, and help the School meet its obligations towards the UAE Data Office and Data Subjects; and (d) help the School answer Data Subject requests (access, correction, deletion, objection).',
      'The Provider may use sub-processors (such as hosting, e-mail delivery, backup and, where switched on, AI services) under written terms that protect School Data at least as well as this Agreement. Where School Data is transferred outside the UAE, the Provider shall do so only as permitted by Articles 22 and 23 of the PDPL.',
      'The Provider does not sell School Data, does not use it for advertising and does not show advertisements to students.',
    ] },
    { title: '7. Child protection and safety', paragraphs: [
      'Both parties shall act in the best interests of the Child, in line with Wadeema’s Law. The Platform limits contact: students may message only their own teachers; parents only the school administration and their children’s teachers; group chats show names only; and the School’s administration can read every chat that includes a student and every reported chat.',
      'The School shall appoint a person responsible for child protection, monitor reports made through the Platform, and report any suspected abuse or danger to a Child to the competent authorities as required by law. The Provider shall cooperate with any lawful request of the competent authorities.',
      'Content supplied by the Provider is intended to be appropriate for school use and respectful of the religious, cultural and moral values of the United Arab Emirates. The School may report any Content it considers inappropriate, and the Provider shall review it promptly and remove or correct it where justified.',
    ] },
    { title: '8. Artificial intelligence features', paragraphs: [
      'Where switched on, AI features (for example lesson-plan drafts, question makers, the student tutor and the help assistant) produce suggestions generated automatically. They may be incomplete or wrong. Teachers must review AI drafts before using them with students, and the School remains responsible for the education it gives.',
      'Questions sent to an AI service do not include Users’ names or logins. Student questions to the tutor may be checked by an automatic safety filter before they reach the AI. The School may switch AI features off at any time.',
    ] },
    { title: '9. Acceptable use', paragraphs: [
      'Users must not use the Platform to publish, send or store anything that is unlawful in the UAE, including content that is offensive to religion or public morals, defamatory, discriminatory, harassing or bullying, or that breaches the privacy of others (including sharing photos or recordings of people without their consent), as set out in Federal Decree-Law No. 34 of 2021 on Combatting Rumours and Cybercrimes.',
      'Users must not share accounts, try to gain unauthorised access, interfere with the Platform’s security, or copy, download, record, scrape or redistribute Content except as the Platform allows. The School shall take appropriate action against Users who break these rules, and the Provider may suspend any account involved.',
    ] },
    { title: '10. Intellectual property', paragraphs: [
      'The Platform and the Content are owned by the Provider or its licensors and are protected by Federal Decree-Law No. 38 of 2021 on Copyrights and Neighbouring Rights and international treaties. The School receives a non-exclusive, non-transferable licence to use the Platform and the licensed Content for its own students and staff during the licence period only.',
      'School Data, and materials created by the School’s teachers, remain the School’s. The School gives the Provider the permission needed to host, copy and display them only to provide the Services.',
    ] },
    { title: '11. Confidentiality', paragraphs: [
      'Each party shall keep confidential the other party’s non-public information received under this Agreement and use it only for this Agreement, except where disclosure is required by law or by a competent authority. This obligation continues for three (3) years after the Agreement ends, and without time limit for Personal Data.',
    ] },
    { title: '12. Availability and support', paragraphs: [
      'The Provider shall use reasonable efforts to keep the Platform available and to carry out planned maintenance outside school hours where possible, and shall give support through the contact details in the Platform. Any specific service levels apply only if agreed in writing.',
      'The Provider keeps regular backups of School Data and shall use reasonable efforts to restore School Data after an incident.',
    ] },
    { title: '13. Warranties', paragraphs: [
      'Each party confirms that it has the right and authority to enter into this Agreement. Except as expressly stated in this Agreement and to the extent permitted by law, the Platform is provided “as is”, and the Provider does not guarantee that it will be uninterrupted or free of errors.',
    ] },
    { title: '14. Limitation of liability', paragraphs: [
      'To the extent permitted by UAE law, neither party is liable for indirect or consequential loss, or for loss of profit, revenue or reputation, and the Provider’s total liability under this Agreement in any twelve (12) months is limited to the fees paid by the School for the Services in those twelve (12) months.',
      'Nothing in this Agreement limits liability for fraud, wilful misconduct or gross negligence, for death or personal injury, or any other liability that cannot be limited under the UAE Civil Transactions Law.',
    ] },
    { title: '15. Indemnity', paragraphs: [
      'The School shall compensate the Provider for claims by third parties caused by School Data or by its Users’ breach of clause 9. The Provider shall compensate the School for claims by third parties that the Content, used as permitted, infringes their intellectual property rights.',
    ] },
    { title: '16. Suspension and termination', paragraphs: [
      'Either party may end this Agreement by written notice if the other party materially breaches it and does not remedy the breach within thirty (30) days of being asked to. The Provider may suspend an account immediately where needed to protect Children, the security of the Platform or to comply with the law.',
      'When this Agreement ends, the School may export its School Data for thirty (30) days. After that, the Provider shall delete or anonymise School Data within ninety (90) days, except copies the law requires it to keep and backups that are deleted in their normal cycle. Clauses 6, 10, 11, 14, 15 and 19 continue after the Agreement ends.',
    ] },
    { title: '17. Force majeure', paragraphs: [
      'Neither party is responsible for delay or failure caused by events beyond its reasonable control, such as natural disasters, epidemics, government action, war, power or internet failures of third parties, provided it informs the other party and takes reasonable steps to reduce the effect.',
    ] },
    { title: '18. Electronic acceptance and changes', paragraphs: [
      'This Agreement is accepted electronically. Under Federal Decree-Law No. 46 of 2021 on Electronic Transactions and Trust Services, the electronic acceptance has the same effect as a handwritten signature. The Platform records the representative’s name, job title, account, date and time, internet address and the exact text accepted, and that record is evidence of this Agreement.',
      'The Provider may update this Agreement. Material changes shall be notified to the School at least thirty (30) days in advance, and the School’s administrator will be asked to accept the new version. If the School does not accept, it may end the Agreement before the change applies.',
    ] },
    { title: '19. Governing law and disputes', paragraphs: [
      `19.1 This Agreement is governed by the federal laws of the United Arab Emirates and, where applicable, the laws of the Emirate of ${p.emirate}.`,
      '19.2 The parties shall first try in good faith to settle any dispute through discussions between senior representatives within thirty (30) days of written notice of the dispute.',
      `19.3 ${disputeText(p)}`,
    ] },
    { title: '20. General', paragraphs: [
      'This Agreement, with the School’s orders, is the entire agreement between the parties about the Services. If any part is found invalid, the rest remains in force. The School may not transfer this Agreement without the Provider’s written consent. Failure to enforce a right is not a waiver of it.',
      `Notices shall be sent by e-mail: to the Provider at ${p.providerEmail || 'the e-mail address shown in the Platform'}, and to the School at ${p.schoolEmail || 'the e-mail address of its administrator'}. This Agreement is made in English; where a competent authority requires an Arabic translation, a certified translation shall be provided.`,
    ] },
  ];
  const more = extra.trim();
  if (more) S.push({ title: '21. Additional terms', paragraphs: more.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean) });
  return S;
}

/** What the signer confirms by ticking, recorded with the acceptance. */
export const CONFIRMATIONS = [
  'I have read this Agreement and I accept it on behalf of the School.',
  'I am authorised to accept this Agreement for the School.',
  'The School has a lawful basis, including parents’ or guardians’ consent where required, for the students’ personal data it adds to the Platform.',
  'The School will supervise students’ use of the Platform and follow its child-protection policy.',
];

export function agreementText(title: string, sections: Section[]) {
  return [title, '', ...sections.flatMap((s) => [s.title, ...s.paragraphs, ''])].join('\n');
}

/** Words in an edited agreement that are filled in for each school. */
export const PLACEHOLDERS = ['{{school}}', '{{schoolAddress}}', '{{schoolEmail}}', '{{emirate}}'];

/** The standard text as a starting point for editing: the company's details written in, the school's left as placeholders. */
export function editableTemplate(p: AgreementParties): Section[] {
  return agreementSections({ ...p, school: '{{school}}', schoolAddress: '{{schoolAddress}}', schoolEmail: '{{schoolEmail}}', emirate: '{{emirate}}' });
}

/** An edited agreement with the school's details filled in (an empty address or e-mail reads naturally). */
export function fillTemplate(sections: Section[], p: Pick<AgreementParties, 'school' | 'schoolAddress' | 'schoolEmail' | 'emirate'>): Section[] {
  const fill = (t: string) => t
    .replace(/,? of \{\{schoolAddress\}\}/g, p.schoolAddress ? `, of ${p.schoolAddress}` : '')
    .replace(/\{\{schoolAddress\}\}/g, p.schoolAddress || 'the School’s address')
    .replace(/\{\{schoolEmail\}\}/g, p.schoolEmail || 'the e-mail address of its administrator')
    .replace(/\{\{school\}\}/g, p.school)
    .replace(/\{\{emirate\}\}/g, p.emirate);
  return sections.map((s) => ({ title: fill(s.title), paragraphs: s.paragraphs.map(fill) }));
}
