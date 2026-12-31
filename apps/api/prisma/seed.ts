/**
 * Seeds reference data + a realistic demo dataset.
 * Usage: npm run db:seed   (safe to re-run: demo data is only created on an empty database)
 */
import { PrismaClient } from '@prisma/client';
import { seedBase } from '../src/seed/base.js';
import { beepsWav, trianglesPng } from '../src/seed/media.js';
import { hashPassword } from '../src/modules/auth/passwords.js';
import { createQuestion, questionInputSchema, type QuestionInput } from '../src/modules/questions/service.js';
import { createExam, publishExam, submitForReview, closeExam } from '../src/modules/exams/service.js';
import { storeMedia } from '../src/modules/media/routes.js';
import { claimAttempt, saveAnswers, startAttempt, submitAttempt } from '../src/modules/attempts/service.js';
import { invalidateSettings } from '../src/modules/settings/service.js';
import { mulberry32 } from '../src/lib/prng.js';
import type { QuestionContent } from '../src/modules/questions/types.js';

const prisma = new PrismaClient();

const PASSWORD = { admin: 'Admin@12345', staff: 'Staff@12345', candidate: 'Candidate@123' };

async function user(email: string, firstName: string, lastName: string, mobile: string, roleCodes: string[], password: string) {
  const roles = await prisma.role.findMany({ where: { code: { in: ['CANDIDATE', ...roleCodes] } } });
  return prisma.user.create({
    data: {
      email,
      firstName,
      lastName,
      mobile,
      status: 'ACTIVE',
      passwordHash: await hashPassword(password),
      termsAcceptedAt: new Date(),
      roles: { create: roles.map((r) => ({ roleId: r.id })) },
    },
  });
}

type Q = Omit<QuestionInput, 'status' | 'tags' | 'lockOptionOrder' | 'partialMarking' | 'defaultMarks' | 'defaultNegativeMarks' | 'difficulty'> & Partial<QuestionInput>;

async function main() {
  await seedBase(prisma);
  invalidateSettings();
  console.log('✔ base data (permissions, roles, templates, certificate template)');

  if (await prisma.user.findFirst({ where: { email: 'admin@examprep.local' } })) {
    console.log('Demo data already present – skipping. Use `npm run db:reset` to rebuild.');
    return;
  }

  // ── Users ──
  const admin = await user('admin@examprep.local', 'Super', 'Admin', '+919000000001', ['SUPER_ADMIN'], PASSWORD.admin);
  await user('examiner@examprep.local', 'Esha', 'Examiner', '+919000000002', ['EXAM_MANAGER'], PASSWORD.staff);
  await user('content@examprep.local', 'Chetan', 'Content', '+919000000003', ['CONTENT_MANAGER'], PASSWORD.staff);
  await user('reports@examprep.local', 'Riya', 'Reports', '+919000000004', ['REPORT_MANAGER'], PASSWORD.staff);
  await user('finance@examprep.local', 'Farhan', 'Finance', '+919000000005', ['FINANCE_MANAGER'], PASSWORD.staff);
  await user('ops@examprep.local', 'Om', 'Operations', '+919000000006', ['ADMIN'], PASSWORD.staff);
  const candidate = await user('candidate@examprep.local', 'Aarav', 'Sharma', '+919876543210', [], PASSWORD.candidate);
  const others = [];
  const names = [['Priya', 'Verma'], ['Rahul', 'Gupta'], ['Sneha', 'Iyer'], ['Vikram', 'Singh'], ['Ananya', 'Das'], ['Karan', 'Mehta'], ['Neha', 'Joshi'], ['Arjun', 'Reddy']];
  for (let i = 0; i < names.length; i++) {
    others.push(await user(`student${i + 1}@examprep.local`, names[i][0], names[i][1], `+91987654${String(3300 + i).padStart(4, '0')}`, [], PASSWORD.candidate));
  }
  await prisma.user.create({ data: { email: 'pending@examprep.local', firstName: 'Pending', lastName: 'User', mobile: '+919811111111', status: 'PENDING_ACTIVATION', termsAcceptedAt: new Date(), roles: { create: [{ role: { connect: { code: 'CANDIDATE' } } }] } } });
  console.log('✔ users');

  // ── Taxonomy ──
  const cat = async (name: string, slug: string, icon: string, sortOrder: number, parentId?: string) =>
    prisma.category.create({ data: { name, slug, icon, sortOrder, parentId: parentId ?? null, description: parentId ? null : `${name} examinations and mock tests` } });
  const ssc = await cat('SSC', 'ssc', '🏛️', 1);
  const sscCgl = await cat('SSC CGL', 'ssc-cgl', '📘', 1, ssc.id);
  const sscChsl = await cat('SSC CHSL', 'ssc-chsl', '📗', 2, ssc.id);
  const banking = await cat('Banking', 'banking', '🏦', 2);
  const ibps = await cat('IBPS', 'ibps', '💳', 1, banking.id);
  await cat('SBI', 'sbi', '🏧', 2, banking.id);
  const railway = await cat('Railway', 'railway', '🚆', 3);
  const rrb = await cat('RRB', 'rrb', '🛤️', 1, railway.id);
  const upsc = await cat('UPSC', 'upsc', '⚖️', 4);
  const cse = await cat('Civil Services', 'civil-services', '🎓', 1, upsc.id);

  const subj = async (name: string, code: string) => prisma.subject.create({ data: { name, code } });
  const GI = await subj('General Intelligence', 'GI');
  const EN = await subj('English', 'EN');
  const QA = await subj('Quantitative Aptitude', 'QA');
  const GA = await subj('General Awareness', 'GA');
  const RE = await subj('Reasoning', 'RE');
  const BA = await subj('Banking Awareness', 'BA');
  console.log('✔ categories & subjects');

  // ── Media ──
  const img = await storeMedia({ buffer: trianglesPng(), originalname: 'triangles.png' }, admin.id);
  const audio = await storeMedia({ buffer: beepsWav(3), originalname: 'three-beeps.wav' }, admin.id);
  const passageEnv = await prisma.passage.create({
    data: {
      code: 'P-ENV-1',
      title: 'Urban Air',
      body: 'Cities across the world are choking on smog. Vehicles, construction dust and factories release fine particles that settle deep in the lungs. Studies link long exposure to asthma, heart disease and shorter lives. Yet clean-air plans succeed where they are enforced: cities that restricted old diesel vehicles and expanded public transport have recorded steady improvements within a decade.',
    },
  });
  console.log('✔ media & passages');

  // ── Questions ──
  const mk = async (q: Q, tags: string[] = []) =>
    prisma.$transaction((tx) =>
      createQuestion(
        tx,
        questionInputSchema.parse({ difficulty: 'MEDIUM', status: 'ACTIVE', defaultMarks: 2, defaultNegativeMarks: 0.5, ...q, tags }),
        admin.id,
      ),
    );
  const sc = (subjectId: string, text: string, options: string[], correct: string, explanation?: string, difficulty: 'EASY' | 'MEDIUM' | 'HARD' = 'MEDIUM') =>
    mk({ type: 'SINGLE_CHOICE', subjectId, difficulty, content: { text, options: options.map((t) => ({ text: t })), correct: [correct], explanation, media: [] } });

  const giQs = [
    await sc(GI.id, 'Find the odd one out: 3, 5, 11, 14, 17', ['3', '5', '14', '17'], 'C', '14 is the only composite number; the rest are prime.', 'EASY'),
    await sc(GI.id, 'If CAT is coded as DBU, how is DOG coded?', ['EPH', 'EOH', 'FPH', 'DPH'], 'A', 'Each letter is shifted forward by one.'),
    await sc(GI.id, 'Complete the series: 2, 6, 12, 20, 30, ?', ['38', '40', '42', '44'], 'C', 'Differences are 4, 6, 8, 10, 12.'),
    await sc(GI.id, 'Pointing to a man, Riya said, "His mother is the only daughter of my mother." How is Riya related to the man?', ['Sister', 'Mother', 'Aunt', 'Grandmother'], 'B', "The only daughter of Riya's mother is Riya herself."),
    await sc(GI.id, 'Which number replaces the question mark? 8 : 64 :: 11 : ?', ['111', '121', '132', '144'], 'B', 'Square of the number.', 'EASY'),
    await mk({ type: 'ASSERTION_REASON', subjectId: GI.id, content: { text: 'The Earth experiences different seasons.', reason: "The Earth's axis is tilted relative to the plane of its orbit.", correct: ['A'], explanation: 'Axial tilt changes the angle of sunlight through the year, causing seasons.', media: [] } }),
    await mk({ type: 'IMAGE_BASED', subjectId: GI.id, difficulty: 'HARD', content: { text: 'How many triangles are there in the figure?', media: [img.id], options: [{ text: '4' }, { text: '5' }, { text: '6' }, { text: '8' }], correct: ['C'], explanation: 'Three small triangles at the top, the two halves split by the median, and the whole triangle: 6.' } }),
  ];
  const enQs = [
    await sc(EN.id, "Choose the synonym of 'ABUNDANT'.", ['Scarce', 'Plentiful', 'Rare', 'Meagre'], 'B', undefined, 'EASY'),
    await sc(EN.id, "Choose the antonym of 'OBSCURE'.", ['Vague', 'Hidden', 'Clear', 'Dim'], 'C'),
    await sc(EN.id, 'Identify the correctly spelt word.', ['Accomodation', 'Acommodation', 'Accommodation', 'Acomodation'], 'C'),
    await sc(EN.id, "Select the correct meaning of the idiom 'to bite the bullet'.", ['To eat quickly', 'To face a difficult situation bravely', 'To get hurt', 'To speak rudely'], 'B'),
    await mk({ type: 'FILL_BLANK', subjectId: EN.id, difficulty: 'EASY', content: { text: "The opposite of 'ancient' is {{1}}.", blanks: [['modern', 'new']], explanation: "'Modern' is the standard antonym.", media: [] } }),
    await mk({ type: 'COMPREHENSION', subjectId: EN.id, content: { text: "What is the author's main concern in the passage?", passageId: passageEnv.id, options: [{ text: 'Air pollution in cities' }, { text: 'Construction costs' }, { text: 'Public transport fares' }, { text: 'Factory wages' }], correct: ['A'], media: [] } }),
    await mk({ type: 'COMPREHENSION', subjectId: EN.id, content: { text: 'According to the passage, which measures improved air quality?', passageId: passageEnv.id, selectionMode: 'MULTIPLE', options: [{ text: 'Restricting old diesel vehicles' }, { text: 'Expanding public transport' }, { text: 'Building more factories' }, { text: 'Increasing construction' }], correct: ['A', 'B'], media: [] } }),
  ];
  const qaQs = [
    await mk({ type: 'NUMERICAL', subjectId: QA.id, difficulty: 'EASY', content: { text: 'What is 15% of 80?', answer: { min: 12, max: 12 }, explanation: '0.15 × 80 = 12', media: [] } }),
    await sc(QA.id, 'A train 120 m long passes a pole in 6 seconds. What is its speed in km/h?', ['60', '72', '80', '90'], 'B', 'Speed = 120/6 = 20 m/s = 72 km/h.'),
    await sc(QA.id, 'The average of five consecutive odd numbers is 25. What is the largest number?', ['27', '29', '31', '33'], 'B', 'Numbers: 21, 23, 25, 27, 29.'),
    await mk({ type: 'MULTIPLE_CHOICE', subjectId: QA.id, partialMarking: true, content: { text: 'Which of the following are prime numbers?', options: [{ text: '2' }, { text: '4' }, { text: '7' }, { text: '9' }, { text: '11' }], correct: ['A', 'C', 'E'], explanation: '2, 7 and 11 are prime.', media: [] } }),
    await sc(QA.id, 'If $x + \\frac{1}{x} = 3$, find $x^2 + \\frac{1}{x^2}$.', ['7', '9', '11', '5'], 'A', '$(x + 1/x)^2 - 2 = 9 - 2 = 7$', 'HARD'),
    await mk({ type: 'NUMERICAL', subjectId: QA.id, content: { text: 'A shopkeeper marks an item at ₹1,250 and gives a 12% discount. What is the selling price (in ₹)?', answer: { min: 1100, max: 1100 }, explanation: '1250 × 0.88 = 1100', media: [] } }),
    await sc(QA.id, 'Simple interest on ₹5,000 at 8% per annum for 3 years is:', ['₹1,000', '₹1,200', '₹1,500', '₹1,800'], 'B', 'SI = 5000 × 8 × 3 / 100 = 1200'),
  ];
  const gaQs = [
    await sc(GA.id, 'What is the capital of India?', ['Mumbai', 'New Delhi', 'Kolkata', 'Chennai'], 'B', undefined, 'EASY'),
    await mk({ type: 'TRUE_FALSE', subjectId: GA.id, difficulty: 'EASY', content: { text: 'The Ganga is the longest river flowing within India.', correct: ['A'], explanation: 'The Ganga is generally regarded as the longest river within India.', media: [] } }),
    await mk({ type: 'MATCH_FOLLOWING', subjectId: GA.id, partialMarking: true, content: { text: 'Match the states with their capitals.', pairs: [{ left: 'Kerala', right: 'Thiruvananthapuram' }, { left: 'Bihar', right: 'Patna' }, { left: 'Odisha', right: 'Bhubaneswar' }, { left: 'Assam', right: 'Dispur' }], media: [] } }),
    await sc(GA.id, 'Who is known as the "Father of the Indian Constitution"?', ['Mahatma Gandhi', 'Jawaharlal Nehru', 'B. R. Ambedkar', 'Sardar Patel'], 'C'),
    await sc(GA.id, 'Which planet is known as the Red Planet?', ['Venus', 'Mars', 'Jupiter', 'Mercury'], 'B', undefined, 'EASY'),
    await mk({ type: 'AUDIO_VIDEO', subjectId: GA.id, difficulty: 'EASY', content: { text: 'Listen to the clip. How many beeps do you hear?', media: [audio.id], options: [{ text: '2' }, { text: '3' }, { text: '4' }, { text: '5' }], correct: ['B'] } }),
    await sc(GA.id, 'The Reserve Bank of India was established in:', ['1935', '1947', '1950', '1969'], 'A'),
  ];
  const reQs = [
    await sc(RE.id, 'Statements: All pens are books. Some books are bags. Conclusion I: Some pens are bags. Conclusion II: Some bags are books.', ['Only I follows', 'Only II follows', 'Both follow', 'Neither follows'], 'B'),
    await sc(RE.id, 'If South-East becomes North, North-East becomes West, what does West become?', ['North-East', 'North-West', 'South-East', 'South'], 'C'),
    await sc(RE.id, 'Find the missing term: AZ, BY, CX, ?', ['DW', 'DV', 'EW', 'DX'], 'A', undefined, 'EASY'),
    await sc(RE.id, 'In a row of 40 students, Ravi is 14th from the left. What is his position from the right?', ['26th', '27th', '28th', '25th'], 'B', '40 − 14 + 1 = 27'),
  ];
  const baQs = [
    await sc(BA.id, 'What does NEFT stand for?', ['National Electronic Funds Transfer', 'Net Electronic Fund Transaction', 'National Easy Funds Transfer', 'New Electronic Funds Transfer'], 'A', undefined, 'EASY'),
    await sc(BA.id, 'The repo rate is the rate at which:', ['Banks lend to customers', 'RBI lends to commercial banks', 'Banks borrow from the public', 'RBI borrows from banks'], 'B'),
    await sc(BA.id, 'Which of these is NOT a public sector bank?', ['Bank of Baroda', 'Canara Bank', 'HDFC Bank', 'Punjab National Bank'], 'C'),
    await mk({ type: 'MULTIPLE_CHOICE', subjectId: BA.id, partialMarking: true, content: { text: 'Which of the following are payment systems operated in India?', options: [{ text: 'UPI' }, { text: 'IMPS' }, { text: 'SWIFT-IN' }, { text: 'RTGS' }], correct: ['A', 'B', 'D'], media: [] } }),
  ];
  // A draft question to demonstrate the bank workflow
  await mk({ type: 'SINGLE_CHOICE', subjectId: GA.id, status: 'DRAFT', content: { text: 'Draft: Which is the national aquatic animal of India?', options: [{ text: 'Dolphin' }, { text: 'Whale' }, { text: 'Turtle' }, { text: 'Shark' }], correct: ['A'], media: [] } });
  console.log('✔ questions (all 10 types)');

  // ── Exams ──
  const now = Date.now();
  const days = (n: number) => new Date(now + n * 86400_000).toISOString();
  type Sec = { name: string; subjectId: string; questions: { id: string }[]; defaultMarks?: number; defaultNegativeMarks?: number };
  const buildExam = async (data: Record<string, unknown>, sections: Sec[], publish: boolean) => {
    const exam = await prisma.$transaction((tx) => createExam(tx, data, admin.id));
    let order = 0;
    for (const s of sections) {
      const sec = await prisma.examSection.create({ data: { examId: exam.id, name: s.name, subjectId: s.subjectId, sortOrder: ++order, defaultMarks: s.defaultMarks ?? null, defaultNegativeMarks: s.defaultNegativeMarks ?? null } });
      let qo = 0;
      for (const q of s.questions) await prisma.examQuestion.create({ data: { examId: exam.id, sectionId: sec.id, questionId: q.id, sortOrder: ++qo } });
    }
    if (publish) {
      await submitForReview(prisma, exam.id);
      await prisma.$transaction((tx) => publishExam(tx, exam.id, admin.id));
    }
    return exam;
  };

  const cgl = await buildExam(
    {
      name: 'SSC CGL Mock Test – 2025 Batch 1',
      code: 'SSC-CGL-2025-B1',
      description: 'Full-length SSC CGL Tier-1 style mock test with four sections. Realistic marking (+2 / −0.5), randomized questions and options, and a detailed performance report.',
      categoryId: sscCgl.id,
      examType: 'MOCK_TEST',
      difficulty: 'MEDIUM',
      durationMinutes: 60,
      maxAttempts: 3,
      endAt: days(90),
      isFeatured: true,
      tags: ['ssc', 'cgl', 'tier-1'],
      instructions: '1. The test contains four sections.\n2. Each correct answer carries **2 marks**; each wrong answer deducts **0.5 marks**.\n3. You may move between questions and change answers any time before submitting.\n4. The test is auto-submitted when the timer reaches zero.',
      settings: { randomizeQuestions: true, randomizeOptions: true, defaultMarks: 2, defaultNegativeMarks: 0.5, passingCriteria: 'PERCENTAGE', passingValue: 40, certificate: { enabled: true, criteria: 'MIN_PERCENTAGE', minPercentage: 60 }, security: { fullScreen: 'PROMPT', detectTabSwitch: true } },
    },
    [
      { name: 'General Intelligence', subjectId: GI.id, questions: giQs, defaultMarks: 2, defaultNegativeMarks: 0.5 },
      { name: 'English', subjectId: EN.id, questions: enQs, defaultMarks: 2, defaultNegativeMarks: 0.5 },
      { name: 'Quantitative Aptitude', subjectId: QA.id, questions: qaQs, defaultMarks: 2, defaultNegativeMarks: 0.5 },
      { name: 'General Awareness', subjectId: GA.id, questions: gaQs, defaultMarks: 2, defaultNegativeMarks: 0.5 },
    ],
    true,
  );

  await buildExam(
    {
      name: 'IBPS PO Prelims Mock 1',
      code: 'IBPS-PO-PRE-01',
      description: 'Premium IBPS PO preliminary mock with reasoning, quantitative aptitude and banking awareness. Includes detailed solutions.',
      categoryId: ibps.id,
      difficulty: 'HARD',
      isFree: false,
      price: 199,
      durationMinutes: 45,
      maxAttempts: 2,
      isFeatured: true,
      tags: ['ibps', 'po', 'banking'],
      settings: { defaultMarks: 1, defaultNegativeMarks: 0.25, randomizeOptions: true, passingCriteria: 'MARKS', passingValue: 4, certificate: { enabled: true, criteria: 'PASS' } },
    },
    [
      { name: 'Reasoning Ability', subjectId: RE.id, questions: reQs, defaultMarks: 1, defaultNegativeMarks: 0.25 },
      { name: 'Quantitative Aptitude', subjectId: QA.id, questions: qaQs.slice(0, 4), defaultMarks: 1, defaultNegativeMarks: 0.25 },
      { name: 'Banking Awareness', subjectId: BA.id, questions: baQs, defaultMarks: 1, defaultNegativeMarks: 0.25 },
    ],
    true,
  );

  await buildExam(
    {
      name: 'RRB NTPC Practice Quiz – All Question Types',
      code: 'RRB-NTPC-QUIZ-01',
      description: 'A short 15-minute practice quiz that showcases every question type: MCQ, multi-select, true/false, numerical, fill in the blank, match the following, assertion & reason, comprehension, image and audio questions. Partial marking enabled.',
      categoryId: rrb.id,
      examType: 'QUIZ',
      difficulty: 'EASY',
      durationMinutes: 15,
      maxAttempts: null,
      tags: ['rrb', 'practice', 'quiz'],
      settings: { negativeMarkingEnabled: false, partialMarkingEnabled: true, defaultMarks: 1, timerWarnings: [5, 2], certificate: { enabled: true, criteria: 'COMPLETION' }, resultSelectionRule: 'LATEST' },
    },
    [
      { name: 'Mixed Practice', subjectId: GA.id, questions: [gaQs[1], gaQs[2], gaQs[5], qaQs[0], qaQs[3], enQs[4], enQs[5], enQs[6], giQs[5], giQs[6]] },
    ],
    true,
  );

  await buildExam(
    {
      name: 'UPSC CSAT Practice Test 1',
      code: 'UPSC-CSAT-01',
      description: 'CSAT Paper-II practice. Opens next week.',
      categoryId: cse.id,
      difficulty: 'HARD',
      durationMinutes: 30,
      startAt: days(7),
      endAt: days(37),
      tags: ['upsc', 'csat'],
      settings: { defaultMarks: 2.5, defaultNegativeMarks: 0.83, resultVisibility: 'AFTER_EXAM_CLOSE' },
    },
    [{ name: 'Comprehension & Reasoning', subjectId: RE.id, questions: [...reQs, enQs[5], enQs[6]] }],
    true,
  );

  await buildExam(
    { name: 'SSC CHSL Mock Test 1 (Draft)', code: 'SSC-CHSL-01', description: 'Work in progress.', categoryId: sscChsl.id, durationMinutes: 60, tags: ['ssc', 'chsl'] },
    [{ name: 'General Intelligence', subjectId: GI.id, questions: giQs.slice(0, 3) }, { name: 'English', subjectId: EN.id, questions: [] }],
    false,
  );

  const closedQuiz = await buildExam(
    {
      name: 'Banking Awareness Weekly Quiz',
      code: 'BANK-WEEKLY-01',
      description: 'Weekly current-affairs quiz. Results are published by the exam team after review.',
      categoryId: banking.id,
      examType: 'QUIZ',
      durationMinutes: 10,
      maxAttempts: 1,
      tags: ['banking', 'weekly'],
      settings: { defaultMarks: 1, defaultNegativeMarks: 0.25, resultVisibility: 'MANUAL', explanationVisibility: 'AFTER_RESULT_PUBLISH' },
    },
    [{ name: 'Banking Awareness', subjectId: BA.id, questions: baQs }],
    true,
  );
  console.log('✔ exams (active, paid, quiz, upcoming, draft, manual-result)');

  // ── Demo attempts through the real engine ──
  const meta = { ip: '127.0.0.1', userAgent: 'seed' };
  const takeExam = async (userId: string, examId: string, skill: number, seed: number) => {
    const { attemptId } = await startAttempt(userId, examId, meta);
    const { clientToken } = await claimAttempt(attemptId, userId, meta);
    const aqs = await prisma.attemptQuestion.findMany({ where: { attemptId }, include: { questionVersion: { include: { question: true } } } });
    const rand = mulberry32(seed);
    const items = aqs.map((aq) => {
      const c = aq.questionVersion.content as unknown as QuestionContent;
      const t = aq.questionVersion.question.type;
      const knows = rand() < skill;
      const skip = rand() < 0.12;
      let response: unknown = null;
      if (!skip) {
        if (c.options) {
          const right = c.correct ?? [];
          const wrong = c.options.map((o) => o.key).filter((k) => !right.includes(k));
          response = { selected: knows ? right : [wrong[Math.floor(rand() * wrong.length)] ?? right[0]] };
        } else if (t === 'NUMERICAL') response = { value: knows ? String(c.answer!.min) : String(c.answer!.min + 3) };
        else if (t === 'FILL_BLANK') response = { blanks: (c.blanks ?? []).map((alts) => (knows ? alts[0] : 'old')) };
        else if (t === 'MATCH_FOLLOWING') {
          const pairs = c.pairs ?? [];
          response = { matches: Object.fromEntries(pairs.map((p, i) => [p.id, knows ? p.rightId : pairs[(i + 1) % pairs.length].rightId])) };
        }
      }
      return { attemptQuestionId: aq.id, seq: 1, visited: true, response, markedForReview: rand() < 0.08, timeSpentDelta: Math.round(20 + rand() * 60) };
    });
    await saveAnswers(attemptId, userId, clientToken, items);
    await submitAttempt(attemptId, { type: 'MANUAL', clientToken, items: [], meta });
    return attemptId;
  };
  const skills = [0.9, 0.75, 0.6, 0.5, 0.4, 0.8, 0.65, 0.3];
  await takeExam(candidate.id, cgl.id, 0.8, 11);
  for (let i = 0; i < others.length; i++) await takeExam(others[i].id, cgl.id, skills[i], 100 + i);
  for (let i = 0; i < 5; i++) await takeExam(others[i].id, closedQuiz.id, skills[i], 200 + i);
  await takeExam(candidate.id, closedQuiz.id, 0.7, 300);
  await closeExam(prisma, closedQuiz.id);
  console.log('✔ demo attempts, results and certificates');

  // ── Coupon ──
  await prisma.coupon.create({ data: { code: 'WELCOME50', description: '50% off for new users', type: 'PERCENT', value: 50, maxDiscount: 150, perUserLimit: 1, isActive: true } });
  await prisma.coupon.create({ data: { code: 'FREEPASS', description: '100% off (demo)', type: 'PERCENT', value: 100, usageLimit: 100, isActive: true } });
  console.log('✔ coupons');

  console.log('\nDemo logins:');
  console.log(`  Super Admin   admin@examprep.local      / ${PASSWORD.admin}`);
  console.log(`  Admin         ops@examprep.local        / ${PASSWORD.staff}`);
  console.log(`  Exam Manager  examiner@examprep.local   / ${PASSWORD.staff}`);
  console.log(`  Content Mgr   content@examprep.local    / ${PASSWORD.staff}`);
  console.log(`  Report Mgr    reports@examprep.local    / ${PASSWORD.staff}`);
  console.log(`  Finance Mgr   finance@examprep.local    / ${PASSWORD.staff}`);
  console.log(`  Candidate     candidate@examprep.local  / ${PASSWORD.candidate}  (mobile 9876543210)`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
