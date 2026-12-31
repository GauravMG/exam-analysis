import { z } from 'zod';

/** ExamConfiguration value object stored in exams.settings (PRD §12.2). */
export const examSettingsSchema = z
  .object({
    negativeMarkingEnabled: z.boolean().default(true),
    defaultMarks: z.number().min(0).max(100).default(1),
    defaultNegativeMarks: z.number().min(0).max(100).default(0.25),
    unattemptedMarks: z.number().min(-100).max(100).default(0),
    partialMarkingEnabled: z.boolean().default(false),
    scoreDecimals: z.number().int().min(0).max(4).default(2),
    minScore: z.enum(['ALLOW_NEGATIVE', 'FLOOR_AT_ZERO']).default('ALLOW_NEGATIVE'),
    scoringModel: z.enum(['STANDARD']).default('STANDARD'),
    randomizeQuestions: z.boolean().default(false),
    randomizeOptions: z.boolean().default(false),
    navigationMode: z.enum(['FREE']).default('FREE'),
    endBehavior: z.enum(['CUT_OFF_AT_END', 'ALLOW_FULL_DURATION']).default('CUT_OFF_AT_END'),
    timerWarnings: z.array(z.number().int().min(1).max(600)).max(5).default([10, 5]),
    autosaveIntervalSeconds: z.number().int().min(10).max(120).default(30),
    passingCriteria: z.enum(['NONE', 'MARKS', 'PERCENTAGE']).default('NONE'),
    passingValue: z.number().min(0).nullable().default(null),
    resultVisibility: z.enum(['IMMEDIATE', 'AFTER_EXAM_CLOSE', 'SCHEDULED', 'MANUAL']).default('IMMEDIATE'),
    resultPublishAt: z.string().datetime({ offset: true }).nullable().default(null),
    showAnswers: z.boolean().default(true),
    explanationVisibility: z.enum(['WITH_RESULT', 'AFTER_EXAM_CLOSE', 'AFTER_RESULT_PUBLISH', 'NEVER']).default('WITH_RESULT'),
    resultSelectionRule: z.enum(['LATEST', 'BEST', 'FIRST', 'ALL']).default('BEST'),
    expectedTotalQuestions: z.number().int().min(1).max(1000).nullable().default(null),
    security: z
      .object({
        fullScreen: z.enum(['OFF', 'PROMPT']).default('OFF'),
        detectTabSwitch: z.boolean().default(true),
        maxTabSwitches: z.number().int().min(1).max(100).nullable().default(null),
        blockCopyPaste: z.boolean().default(false),
      })
      .default({}),
    certificate: z
      .object({
        enabled: z.boolean().default(false),
        criteria: z.enum(['PASS', 'MIN_PERCENTAGE', 'COMPLETION']).default('PASS'),
        minPercentage: z.number().min(0).max(100).nullable().default(null),
        templateId: z.string().uuid().nullable().default(null),
      })
      .default({}),
  })
  .superRefine((s, ctx) => {
    if (s.passingCriteria === 'PERCENTAGE' && (s.passingValue === null || s.passingValue <= 0 || s.passingValue > 100)) {
      ctx.addIssue({ code: 'custom', path: ['passingValue'], message: 'Passing percentage must be between 0 and 100.' });
    }
    if (s.passingCriteria === 'MARKS' && (s.passingValue === null || s.passingValue <= 0)) {
      ctx.addIssue({ code: 'custom', path: ['passingValue'], message: 'Passing marks must be greater than 0.' });
    }
    if (s.resultVisibility === 'SCHEDULED' && !s.resultPublishAt) {
      ctx.addIssue({ code: 'custom', path: ['resultPublishAt'], message: 'Result publish date is required for scheduled visibility.' });
    }
    if (s.certificate.enabled && s.certificate.criteria === 'MIN_PERCENTAGE' && s.certificate.minPercentage === null) {
      ctx.addIssue({ code: 'custom', path: ['certificate', 'minPercentage'], message: 'Minimum percentage is required.' });
    }
    if (s.certificate.enabled && s.certificate.criteria === 'PASS' && s.passingCriteria === 'NONE') {
      ctx.addIssue({ code: 'custom', path: ['certificate', 'criteria'], message: 'Certificate criteria "Pass" requires passing criteria to be configured.' });
    }
    if (new Set(s.timerWarnings).size !== s.timerWarnings.length) {
      ctx.addIssue({ code: 'custom', path: ['timerWarnings'], message: 'Timer warnings must be unique.' });
    }
  });

export type ExamSettings = z.infer<typeof examSettingsSchema>;

export const defaultExamSettings = (): ExamSettings => examSettingsSchema.parse({});

/** Parses stored settings tolerantly (fills defaults for newly added keys). */
export function readSettings(raw: unknown): ExamSettings {
  const r = examSettingsSchema.safeParse(raw ?? {});
  if (r.success) return r.data;
  // fall back to merging with defaults if stored data predates a validation rule
  return { ...defaultExamSettings(), ...(raw as object) } as ExamSettings;
}
