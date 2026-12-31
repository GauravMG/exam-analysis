import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma, Prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { paginationSchema, pageArgs, pageMeta } from '../../lib/http.js';
import { sendCsv, toCsv } from '../../lib/csv.js';
import { requirePermission } from '../../middleware/auth.js';
import { auditReq } from '../audit/service.js';
import { CSV_COLUMNS, TEMPLATE_ROWS } from './csv-format.js';
import { commitRows, importStatusFromCounts, MAX_BYTES, nextImportCode, parseCsv, validateRows, type PlannedRow, type RowIssue } from './service.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_BYTES, files: 1 } });
export const adminImportsRouter = Router();

adminImportsRouter.get('/template', requirePermission('question.import'), (_req, res) => {
  sendCsv(res, 'question-import-template.csv', toCsv(TEMPLATE_ROWS, [...CSV_COLUMNS]));
});

adminImportsRouter.post('/', requirePermission('question.import'), upload.single('file'), async (req, res) => {
  const body = z
    .object({
      targetExamId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
      targetSectionId: z.string().uuid().optional().or(z.literal('').transform(() => undefined)),
      defaultStatus: z.enum(['ACTIVE', 'DRAFT']).default('ACTIVE'),
    })
    .parse(req.body ?? {});
  const file = req.file;
  if (!file) throw errors.badRequest('NO_FILE', 'Choose a CSV file to upload.');
  if (!/\.csv$/i.test(file.originalname)) throw errors.badRequest('NOT_CSV', 'Only .csv files are accepted. In Excel use "Save As → CSV UTF-8".');
  if (body.targetExamId) {
    const exam = await prisma.exam.findUnique({ where: { id: body.targetExamId } });
    if (!exam || exam.deletedAt) throw errors.validation([{ path: 'targetExamId', message: 'Target exam not found.' }]);
    if (exam.status === 'ARCHIVED') throw errors.validation([{ path: 'targetExamId', message: 'Cannot import into an archived exam.' }]);
    if (body.targetSectionId) {
      const sec = await prisma.examSection.findFirst({ where: { id: body.targetSectionId, examId: exam.id } });
      if (!sec) throw errors.validation([{ path: 'targetSectionId', message: 'Section does not belong to the target exam.' }]);
    }
  }

  const { rows, error } = parseCsv(file.buffer);
  let issues: RowIssue[] = [];
  let planned: PlannedRow[] = [];
  if (!error) {
    const v = await validateRows(prisma, rows, { targetExamId: body.targetExamId, targetSectionId: body.targetSectionId, defaultStatus: body.defaultStatus });
    issues = v.issues;
    planned = v.planned;
  }
  const errorRows = issues.filter((i) => i.errors.length).length;
  const imp = await prisma.$transaction(async (tx) =>
    tx.questionImport.create({
      data: {
        importCode: await nextImportCode(tx),
        fileName: file.originalname.slice(0, 200),
        status: error ? 'FAILED' : 'VALIDATED',
        targetExamId: body.targetExamId ?? null,
        targetSectionId: body.targetSectionId ?? null,
        defaultStatus: body.defaultStatus,
        totalRows: rows.length,
        validRows: planned.length,
        errorRows,
        fileError: error,
        errors: issues.filter((i) => i.errors.length || i.warnings.length) as never,
        rows: planned as never,
        rawRows: rows as never,
        uploadedById: req.auth!.user.id,
        expiresAt: new Date(Date.now() + 24 * 3600_000),
      },
    }),
  );
  res.status(201).json({ data: await importView(imp.id) });
});

async function importView(id: string) {
  const imp = await prisma.questionImport.findUnique({ where: { id }, include: { targetExam: { select: { id: true, name: true, code: true } } } });
  if (!imp) throw errors.notFound('Import');
  const planned = (imp.rows as unknown as PlannedRow[] | null) ?? [];
  const uploader = imp.uploadedById ? await prisma.user.findUnique({ where: { id: imp.uploadedById }, select: { firstName: true, lastName: true, email: true } }) : null;
  const section = imp.targetSectionId ? await prisma.examSection.findUnique({ where: { id: imp.targetSectionId }, select: { name: true } }) : null;
  const issues = imp.errors as unknown as RowIssue[];
  return {
    id: imp.id,
    importCode: imp.importCode,
    fileName: imp.fileName,
    status: imp.status,
    mode: imp.mode,
    fileError: imp.fileError,
    targetExam: imp.targetExam,
    targetSection: section?.name ?? null,
    defaultStatus: imp.defaultStatus,
    totalRows: imp.totalRows,
    validRows: imp.validRows,
    errorRows: imp.errorRows,
    importedRows: imp.importedRows,
    warningRows: issues.filter((i) => i.warnings.length && !i.errors.length).length,
    newCount: planned.filter((p) => p.action === 'create').length,
    updateCount: planned.filter((p) => p.action === 'update').length,
    issues,
    preview: planned.slice(0, 100).map((p) => ({
      row: p.row,
      action: p.action,
      code: p.input.code ?? '(auto)',
      type: p.input.type,
      text: p.input.content.text.slice(0, 200),
      options: (p.input.content.options ?? []).map((o) => o.text).filter(Boolean),
      correct: p.input.content.correct ?? p.input.content.answer ?? p.input.content.blanks ?? (p.input.content.pairs ? 'pairs' : null),
      marks: p.input.defaultMarks,
      negativeMarks: p.input.defaultNegativeMarks,
      difficulty: p.input.difficulty,
      section: p.sectionId ? p.sectionId : null,
    })),
    uploadedBy: uploader,
    createdAt: imp.createdAt,
    committedAt: imp.committedAt,
    expiresAt: imp.expiresAt,
  };
}

adminImportsRouter.get('/', requirePermission('question.import'), async (req, res) => {
  const q = paginationSchema.parse(req.query);
  const [rows, total] = await Promise.all([
    prisma.questionImport.findMany({
      orderBy: { createdAt: 'desc' },
      ...pageArgs(q),
      select: { id: true, importCode: true, fileName: true, status: true, mode: true, totalRows: true, validRows: true, errorRows: true, importedRows: true, createdAt: true, committedAt: true, uploadedById: true, targetExam: { select: { name: true, code: true } } },
    }),
    prisma.questionImport.count(),
  ]);
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.uploadedById!).filter(Boolean) } }, select: { id: true, firstName: true, lastName: true } });
  const byId = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName ?? ''}`.trim()]));
  res.json({ data: rows.map((r) => ({ ...r, uploadedBy: r.uploadedById ? byId.get(r.uploadedById) ?? null : null })), meta: pageMeta(q, total) });
});

adminImportsRouter.get('/:id', requirePermission('question.import'), async (req, res) => {
  res.json({ data: await importView(z.string().uuid().parse(req.params.id)) });
});

adminImportsRouter.get('/:id/errors.csv', requirePermission('question.import'), async (req, res) => {
  const imp = await prisma.questionImport.findUnique({ where: { id: z.string().uuid().parse(req.params.id) } });
  if (!imp) throw errors.notFound('Import');
  const raw = (imp.rawRows as unknown as Record<string, string>[] | null) ?? [];
  const issues = new Map((imp.errors as unknown as RowIssue[]).map((i) => [i.row, i]));
  const out = raw
    .map((r, i) => ({ r, issue: issues.get(i + 2), row: i + 2 }))
    .filter((x) => x.issue && (x.issue.errors.length || x.issue.warnings.length))
    .map((x) => ({ Row: String(x.row), Errors: x.issue!.errors.join(' | '), Warnings: x.issue!.warnings.join(' | '), ...x.r }));
  if (imp.fileError) out.unshift({ Row: '-', Errors: imp.fileError, Warnings: '' } as never);
  sendCsv(res, `${imp.importCode}-errors.csv`, toCsv(out, ['Row', 'Errors', 'Warnings', ...CSV_COLUMNS]));
});

adminImportsRouter.post('/:id/commit', requirePermission('question.import'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const { mode } = z.object({ mode: z.enum(['ALL_OR_NOTHING', 'VALID_ONLY']).default('ALL_OR_NOTHING') }).parse(req.body ?? {});
  const imp = await prisma.questionImport.findUnique({ where: { id } });
  if (!imp) throw errors.notFound('Import');
  if (imp.status !== 'VALIDATED') throw errors.conflict('IMPORT_NOT_COMMITTABLE', `This import is ${imp.status.toLowerCase()} and cannot be committed.`);
  if (imp.expiresAt < new Date()) {
    await prisma.questionImport.update({ where: { id }, data: { status: 'EXPIRED' } });
    throw errors.conflict('IMPORT_EXPIRED', 'This import has expired. Please upload the file again.');
  }
  if (mode === 'ALL_OR_NOTHING' && imp.errorRows > 0) {
    throw errors.conflict('IMPORT_HAS_ERRORS', `Fix the ${imp.errorRows} invalid row(s) or choose "Import valid rows only".`);
  }
  const planned = (imp.rows as unknown as PlannedRow[]) ?? [];
  if (planned.length === 0) throw errors.conflict('IMPORT_EMPTY', 'There are no valid rows to import.');
  if (imp.targetExamId) {
    const exam = await prisma.exam.findUnique({ where: { id: imp.targetExamId } });
    if (!exam || exam.status === 'ARCHIVED') throw errors.conflict('IMPORT_EXPIRED', 'The target exam is no longer available. Please upload again.');
  }
  // Atomic claim prevents double-commit
  const claimed = await prisma.questionImport.updateMany({ where: { id, status: 'VALIDATED' }, data: { status: 'COMPLETED', mode } });
  if (claimed.count !== 1) throw errors.conflict('IMPORT_NOT_COMMITTABLE', 'This import is already being committed.');
  try {
    const imported = await prisma.$transaction((tx) => commitRows(tx, id, planned, req.auth!.user.id, imp.targetExamId), { timeout: 600_000, maxWait: 10_000 });
    const status = importStatusFromCounts(imported, imp.errorRows);
    await prisma.questionImport.update({ where: { id }, data: { status, importedRows: imported, committedAt: new Date() } });
    await auditReq(req)({ action: 'QUESTIONS_IMPORTED', entityType: 'question_import', entityId: id, after: { importCode: imp.importCode, mode, imported, failed: imp.errorRows, targetExamId: imp.targetExamId } });
  } catch (e) {
    await prisma.questionImport.update({ where: { id }, data: { status: 'FAILED', fileError: `Commit failed and was rolled back: ${(e as Error).message.slice(0, 300)}` } });
    throw e;
  }
  res.json({ data: await importView(id) });
});

adminImportsRouter.post('/:id/cancel', requirePermission('question.import'), async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const r = await prisma.questionImport.updateMany({ where: { id, status: 'VALIDATED' }, data: { status: 'CANCELLED', rows: Prisma.DbNull } });
  if (r.count !== 1) throw errors.conflict('IMPORT_NOT_COMMITTABLE', 'Only validated imports can be cancelled.');
  res.json({ data: await importView(id) });
});
