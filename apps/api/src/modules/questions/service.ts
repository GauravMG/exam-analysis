import type { Difficulty, QuestionStatus, QuestionType } from '@prisma/client';
import { z } from 'zod';
import { prisma, type Db } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { nextCounter, pad } from '../../lib/counters.js';
import { getSettings } from '../settings/service.js';
import { buildContent, contentHash, contentInputSchema, QUESTION_TYPES, type MediaRef, type PassageRef, type QuestionContent } from './types.js';

export const questionInputSchema = z.object({
  code: z
    .string()
    .trim()
    .max(40)
    .regex(/^[A-Za-z0-9_.-]+$/, 'Question ID may contain letters, numbers, _ . -')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  type: z.enum(QUESTION_TYPES as [QuestionType, ...QuestionType[]]),
  subjectId: z.string().uuid().nullish(),
  categoryId: z.string().uuid().nullish(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM'),
  status: z.enum(['DRAFT', 'ACTIVE']).default('ACTIVE'),
  tags: z.array(z.string().trim().toLowerCase().min(1).max(30)).max(20).default([]),
  defaultMarks: z.number().min(0).max(100).default(1),
  defaultNegativeMarks: z.number().min(0).max(100).default(0),
  partialMarking: z.boolean().default(false),
  lockOptionOrder: z.boolean().default(false),
  content: contentInputSchema,
});
export type QuestionInput = z.infer<typeof questionInputSchema>;

export async function resolveMedia(db: Db, ids: string[]): Promise<MediaRef[]> {
  if (!ids.length) return [];
  const rows = await db.mediaAsset.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) throw errors.validation([{ path: 'content.media', message: `Media not found: ${missing.join(', ')}` }]);
  return ids.map((id) => {
    const m = byId.get(id)!;
    return { id: m.id, kind: m.kind, mimeType: m.mimeType, name: m.originalName };
  });
}

async function resolvePassage(db: Db, type: QuestionType, passageId: string | null | undefined): Promise<PassageRef | null> {
  if (type !== 'COMPREHENSION' || !passageId) return null;
  const p = await db.passage.findUnique({ where: { id: passageId } });
  if (!p) throw errors.validation([{ path: 'content.passageId', message: 'Passage not found.' }]);
  return { code: p.code, title: p.title, body: p.body };
}

async function prepare(db: Db, input: QuestionInput) {
  const settings = await getSettings(db);
  const optionMedia = (input.content.options ?? []).map((o) => o.mediaId).filter((x): x is string => !!x);
  if (optionMedia.length) await resolveMedia(db, optionMedia);
  const media = await resolveMedia(db, input.content.media ?? []);
  const passage = await resolvePassage(db, input.type, input.content.passageId);
  const { content, errors: problems } = buildContent(input.type, input.content, media, passage, {
    minOptions: settings['question.minOptions'],
    maxOptions: settings['question.maxOptions'],
  });
  if (problems.length) throw errors.validation(problems.map((m) => ({ path: 'content', message: m })));
  const mediaIds = [...new Set([...media.map((m) => m.id), ...optionMedia])];
  return { content, mediaIds };
}

async function connectTags(db: Db, names: string[]) {
  const ids: string[] = [];
  for (const name of [...new Set(names)]) {
    const tag = await db.tag.upsert({ where: { name }, create: { name }, update: {} });
    ids.push(tag.id);
  }
  return ids;
}

export async function nextQuestionCode(db: Db) {
  return `Q-${pad(await nextCounter(db, 'question_code'), 6)}`;
}

export async function createQuestion(db: Db, input: QuestionInput, userId: string | null, extra: { importId?: string | null; passageId?: string | null } = {}) {
  const { content, mediaIds } = await prepare(db, input);
  const code = input.code ? input.code.toUpperCase() : await nextQuestionCode(db);
  if (input.code && (await db.question.findUnique({ where: { code } }))) {
    throw errors.conflict('QUESTION_CODE_TAKEN', `Question ID ${code} already exists.`, [{ path: 'code', message: 'Question ID already exists.' }]);
  }
  const tagIds = await connectTags(db, input.tags);
  const q = await db.question.create({
    data: {
      code,
      type: input.type,
      subjectId: input.subjectId ?? null,
      categoryId: input.categoryId ?? null,
      difficulty: input.difficulty as Difficulty,
      status: input.status as QuestionStatus,
      passageId: extra.passageId ?? input.content.passageId ?? null,
      importId: extra.importId ?? null,
      createdById: userId,
      updatedById: userId,
      tags: { create: tagIds.map((tagId) => ({ tagId })) },
    },
  });
  const v = await db.questionVersion.create({
    data: {
      questionId: q.id,
      versionNumber: 1,
      content: content as never,
      defaultMarks: input.defaultMarks,
      defaultNegativeMarks: input.defaultNegativeMarks,
      partialMarking: input.partialMarking,
      lockOptionOrder: input.lockOptionOrder,
      contentHash: contentHash(input.type, content),
      createdById: userId,
      media: { create: mediaIds.map((mediaId) => ({ mediaId })) },
    },
  });
  return db.question.update({ where: { id: q.id }, data: { currentVersionId: v.id }, include: { currentVersion: true } });
}

/**
 * Updates a question. If its current version is locked (used by a published exam version),
 * a new immutable version is created; otherwise the draft version is updated in place (PRD §31.1).
 */
export async function updateQuestion(db: Db, id: string, input: QuestionInput, userId: string | null) {
  const q = await db.question.findUnique({ where: { id }, include: { currentVersion: true } });
  if (!q || q.deletedAt) throw errors.notFound('Question');
  const locked = !!q.currentVersion?.isLocked;
  if (locked && input.type !== q.type) throw errors.conflict('TYPE_CHANGE_NOT_ALLOWED', 'The question type cannot be changed once the question is used in a published exam.');
  const { content, mediaIds } = await prepare(db, input);
  const tagIds = await connectTags(db, input.tags);
  await db.questionTag.deleteMany({ where: { questionId: id } });
  await db.questionTag.createMany({ data: tagIds.map((tagId) => ({ questionId: id, tagId })) });
  const versionData = {
    content: content as never,
    defaultMarks: input.defaultMarks,
    defaultNegativeMarks: input.defaultNegativeMarks,
    partialMarking: input.partialMarking,
    lockOptionOrder: input.lockOptionOrder,
    contentHash: contentHash(input.type, content),
  };
  let versionCreated = false;
  let versionId = q.currentVersionId;
  if (!q.currentVersion || locked) {
    const last = await db.questionVersion.aggregate({ where: { questionId: id }, _max: { versionNumber: true } });
    const v = await db.questionVersion.create({
      data: { questionId: id, versionNumber: (last._max.versionNumber ?? 0) + 1, createdById: userId, ...versionData, media: { create: mediaIds.map((mediaId) => ({ mediaId })) } },
    });
    versionId = v.id;
    versionCreated = true;
  } else {
    await db.questionVersionMedia.deleteMany({ where: { questionVersionId: q.currentVersion.id } });
    await db.questionVersion.update({
      where: { id: q.currentVersion.id },
      data: { ...versionData, media: { create: mediaIds.map((mediaId) => ({ mediaId })) } },
    });
  }
  const updated = await db.question.update({
    where: { id },
    data: {
      type: input.type,
      subjectId: input.subjectId ?? null,
      categoryId: input.categoryId ?? null,
      difficulty: input.difficulty as Difficulty,
      status: q.status === 'RETIRED' ? 'RETIRED' : (input.status as QuestionStatus),
      passageId: input.content.passageId ?? (input.type === 'COMPREHENSION' ? q.passageId : null),
      updatedById: userId,
      currentVersionId: versionId,
    },
    include: { currentVersion: true },
  });
  if (versionCreated) await markExamsChanged(db, id);
  return { question: updated, versionCreated, before: q };
}

/** Flags published exams that reference the question as having unpublished changes. */
export async function markExamsChanged(db: Db, questionId: string) {
  const eqs = await db.examQuestion.findMany({ where: { questionId }, select: { examId: true } });
  if (eqs.length) {
    await db.exam.updateMany({
      where: { id: { in: eqs.map((e) => e.examId) }, status: { in: ['PUBLISHED', 'ACTIVE', 'CLOSED'] } },
      data: { hasUnpublishedChanges: true },
    });
  }
}

export async function questionUsage(db: Db, questionId: string) {
  const [mappings, attempts, lockedVersions] = await Promise.all([
    db.examQuestion.findMany({ where: { questionId }, include: { exam: { select: { id: true, name: true, code: true, status: true } }, section: { select: { name: true } } } }),
    db.attemptQuestion.count({ where: { questionVersion: { questionId } } }),
    db.questionVersion.count({ where: { questionId, isLocked: true } }),
  ]);
  return {
    exams: mappings.map((m) => ({ examId: m.exam.id, examName: m.exam.name, examCode: m.exam.code, status: m.exam.status, section: m.section.name })),
    attemptCount: attempts,
    lockedVersions,
  };
}

export async function deleteQuestion(db: Db, id: string) {
  const usage = await questionUsage(db, id);
  if (usage.lockedVersions > 0 || usage.attemptCount > 0) {
    throw errors.conflict('IN_USE', 'This question is used in published exams or attempts. Retire it instead of deleting.');
  }
  const nonDraft = usage.exams.filter((e) => !['DRAFT', 'IN_REVIEW'].includes(e.status));
  if (nonDraft.length) throw errors.conflict('IN_USE', `Remove the question from published exams first: ${nonDraft.map((e) => e.examCode).join(', ')}`);
  await db.examQuestion.deleteMany({ where: { questionId: id } });
  await db.question.update({ where: { id }, data: { deletedAt: new Date(), currentVersionId: null, code: `DELETED-${id.slice(0, 8)}-${Date.now()}` } });
  return usage;
}

/** Propagates a passage edit to all linked comprehension questions (new versions where locked). */
export async function propagatePassage(db: Db, passageId: string, userId: string | null) {
  const passage = await db.passage.findUniqueOrThrow({ where: { id: passageId } });
  const questions = await db.question.findMany({ where: { passageId, deletedAt: null }, include: { currentVersion: true } });
  let updated = 0;
  for (const q of questions) {
    if (!q.currentVersion) continue;
    const c = q.currentVersion.content as unknown as QuestionContent;
    const content: QuestionContent = { ...c, passage: { code: passage.code, title: passage.title, body: passage.body } };
    if (q.currentVersion.isLocked) {
      const last = await db.questionVersion.aggregate({ where: { questionId: q.id }, _max: { versionNumber: true } });
      const mediaLinks = await db.questionVersionMedia.findMany({ where: { questionVersionId: q.currentVersion.id } });
      const v = await db.questionVersion.create({
        data: {
          questionId: q.id,
          versionNumber: (last._max.versionNumber ?? 0) + 1,
          content: content as never,
          defaultMarks: q.currentVersion.defaultMarks,
          defaultNegativeMarks: q.currentVersion.defaultNegativeMarks,
          partialMarking: q.currentVersion.partialMarking,
          lockOptionOrder: q.currentVersion.lockOptionOrder,
          contentHash: contentHash(q.type, content),
          createdById: userId,
          media: { create: mediaLinks.map((m) => ({ mediaId: m.mediaId })) },
        },
      });
      await db.question.update({ where: { id: q.id }, data: { currentVersionId: v.id, updatedById: userId } });
      await markExamsChanged(db, q.id);
    } else {
      await db.questionVersion.update({ where: { id: q.currentVersion.id }, data: { content: content as never } });
    }
    updated++;
  }
  return updated;
}

/** Serialises a question for admin APIs. */
export function adminQuestionView<T extends { currentVersion: { content: unknown; defaultMarks: unknown; defaultNegativeMarks: unknown } | null }>(q: T) {
  return {
    ...q,
    currentVersion: q.currentVersion
      ? { ...q.currentVersion, defaultMarks: Number(q.currentVersion.defaultMarks), defaultNegativeMarks: Number(q.currentVersion.defaultNegativeMarks) }
      : null,
  };
}

export async function getQuestionInputFromVersion(questionId: string) {
  const q = await prisma.question.findUniqueOrThrow({ where: { id: questionId }, include: { currentVersion: true, tags: { include: { tag: true } } } });
  return q;
}
