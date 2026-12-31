import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { errors } from '../../lib/errors.js';
import { num, round2 } from '../../lib/decimal.js';
import { sendCsv, toCsv } from '../../lib/csv.js';
import { hasPermission, requirePermission } from '../../middleware/auth.js';
import type { GroupStats } from '../scoring/engine.js';
import type { QuestionContent } from '../questions/types.js';

export const adminReportsRouter = Router();
export const adminDashboardRouter = Router();

const filtersSchema = z.object({
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  examId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  sectionKey: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
  format: z.enum(['json', 'csv']).default('json'),
});
type Filters = z.infer<typeof filtersSchema>;

interface Report {
  title: string;
  columns: { key: string; label: string }[];
  rows: Record<string, unknown>[];
  summary?: Record<string, unknown>;
  chart?: { type: 'bar' | 'line'; x: string; series: { key: string; label: string }[] };
}

function range(f: Filters) {
  const to = f.to ? new Date(f.to) : new Date();
  const from = f.from ? new Date(f.from) : new Date(to.getTime() - 30 * 86400_000);
  return { from, to };
}

const examFilterSql = (f: Filters) =>
  Prisma.sql`${f.examId ? Prisma.sql`AND e.id = ${f.examId}::uuid` : Prisma.empty} ${
    f.categoryId ? Prisma.sql`AND (e.category_id = ${f.categoryId}::uuid OR e.category_id IN (SELECT id FROM categories WHERE parent_id = ${f.categoryId}::uuid))` : Prisma.empty
  }`;

const reports: Record<string, { permission?: 'payment.read' | 'order.read'; build: (f: Filters) => Promise<Report> }> = {
  'users-summary': {
    async build(f) {
      const { from, to } = range(f);
      const [total, newUsers, activated, pending, inactive, activeRows] = await Promise.all([
        prisma.user.count({ where: { deletedAt: null } }),
        prisma.user.count({ where: { deletedAt: null, createdAt: { gte: from, lte: to } } }),
        prisma.user.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
        prisma.user.count({ where: { deletedAt: null, status: 'PENDING_ACTIVATION' } }),
        prisma.user.count({ where: { deletedAt: null, status: 'INACTIVE' } }),
        prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(DISTINCT u.id) AS n FROM users u WHERE u.deleted_at IS NULL AND ((u.last_login_at BETWEEN ${from} AND ${to}) OR EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id AND a.started_at BETWEEN ${from} AND ${to}))`,
      ]);
      const rows = [
        { metric: 'Total users', value: total },
        { metric: `New users (${from.toISOString().slice(0, 10)} – ${to.toISOString().slice(0, 10)})`, value: newUsers },
        { metric: 'Active users in period (logged in or attempted)', value: Number(activeRows[0].n) },
        { metric: 'Activated accounts', value: activated },
        { metric: 'Pending activation', value: pending },
        { metric: 'Deactivated', value: inactive },
      ];
      return { title: 'Users summary', columns: [{ key: 'metric', label: 'Metric' }, { key: 'value', label: 'Value' }], rows };
    },
  },
  registrations: {
    async build(f) {
      const { from, to } = range(f);
      const rows = await prisma.$queryRaw<{ day: Date; registrations: bigint; activated: bigint }[]>`
        SELECT date_trunc('day', created_at) AS day, COUNT(*) AS registrations, COUNT(*) FILTER (WHERE status <> 'PENDING_ACTIVATION') AS activated
        FROM users WHERE deleted_at IS NULL AND created_at BETWEEN ${from} AND ${to} GROUP BY 1 ORDER BY 1`;
      return {
        title: 'Registrations by date',
        columns: [{ key: 'date', label: 'Date' }, { key: 'registrations', label: 'Registrations' }, { key: 'activated', label: 'Activated' }],
        rows: rows.map((r) => ({ date: r.day.toISOString().slice(0, 10), registrations: Number(r.registrations), activated: Number(r.activated) })),
        chart: { type: 'bar', x: 'date', series: [{ key: 'registrations', label: 'Registrations' }, { key: 'activated', label: 'Activated' }] },
      };
    },
  },
  'exams-summary': {
    async build(f) {
      const { from, to } = range(f);
      const byStatus = await prisma.exam.groupBy({ by: ['status'], where: { deletedAt: null, ...(f.categoryId ? { OR: [{ categoryId: f.categoryId }, { category: { parentId: f.categoryId } }] } : {}) }, _count: { _all: true } });
      const rows = await prisma.$queryRaw<{ id: string; name: string; code: string; status: string; attempts: bigint; candidates: bigint }[]>`
        SELECT e.id, e.name, e.code, e.status, COUNT(a.id) AS attempts, COUNT(DISTINCT a.user_id) AS candidates
        FROM exams e LEFT JOIN attempts a ON a.exam_id = e.id AND a.started_at BETWEEN ${from} AND ${to}
        WHERE e.deleted_at IS NULL ${examFilterSql(f)}
        GROUP BY e.id ORDER BY attempts DESC, e.name`;
      const statusCounts = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all]));
      return {
        title: 'Exam summary',
        summary: { totalExams: byStatus.reduce((s, x) => s + x._count._all, 0), ...statusCounts },
        columns: [{ key: 'name', label: 'Exam' }, { key: 'code', label: 'Code' }, { key: 'status', label: 'Status' }, { key: 'attempts', label: 'Attempts (period)' }, { key: 'candidates', label: 'Unique candidates' }],
        rows: rows.map((r) => ({ name: r.name, code: r.code, status: r.status, attempts: Number(r.attempts), candidates: Number(r.candidates) })),
        chart: { type: 'bar', x: 'code', series: [{ key: 'attempts', label: 'Attempts' }] },
      };
    },
  },
  'exam-performance': {
    async build(f) {
      const { from, to } = range(f);
      const rows = await prisma.$queryRaw<
        { name: string; code: string; started: bigint; submitted: bigint; evaluated: bigint; avg_score: number | null; max_score: number | null; min_score: number | null; avg_pct: number | null; passed: bigint; with_criteria: bigint; avg_time: number | null }[]
      >`
        SELECT e.name, e.code,
          COUNT(a.id) FILTER (WHERE a.status <> 'INVALIDATED') AS started,
          COUNT(a.id) FILTER (WHERE a.status IN ('SUBMITTED','AUTO_SUBMITTED')) AS submitted,
          COUNT(r.id) FILTER (WHERE r.status = 'EVALUATED' AND a.status <> 'INVALIDATED') AS evaluated,
          AVG(r.obtained_marks) FILTER (WHERE r.status = 'EVALUATED' AND a.status <> 'INVALIDATED')::float AS avg_score,
          MAX(r.obtained_marks) FILTER (WHERE r.status = 'EVALUATED' AND a.status <> 'INVALIDATED')::float AS max_score,
          MIN(r.obtained_marks) FILTER (WHERE r.status = 'EVALUATED' AND a.status <> 'INVALIDATED')::float AS min_score,
          AVG(r.percentage) FILTER (WHERE r.status = 'EVALUATED' AND a.status <> 'INVALIDATED')::float AS avg_pct,
          COUNT(r.id) FILTER (WHERE r.passed = true AND a.status <> 'INVALIDATED') AS passed,
          COUNT(r.id) FILTER (WHERE r.passed IS NOT NULL AND a.status <> 'INVALIDATED') AS with_criteria,
          AVG(r.time_taken_seconds) FILTER (WHERE r.status = 'EVALUATED')::float AS avg_time
        FROM exams e JOIN attempts a ON a.exam_id = e.id AND a.started_at BETWEEN ${from} AND ${to}
        LEFT JOIN results r ON r.attempt_id = a.id
        WHERE e.deleted_at IS NULL ${examFilterSql(f)}
        GROUP BY e.id ORDER BY started DESC`;
      return {
        title: 'Exam performance',
        columns: [
          { key: 'name', label: 'Exam' },
          { key: 'started', label: 'Attempts' },
          { key: 'submitted', label: 'Submitted' },
          { key: 'completionRate', label: 'Completion %' },
          { key: 'avgScore', label: 'Avg score' },
          { key: 'highest', label: 'Highest' },
          { key: 'lowest', label: 'Lowest' },
          { key: 'avgPercentage', label: 'Avg %' },
          { key: 'passRate', label: 'Pass rate %' },
          { key: 'avgTimeMin', label: 'Avg time (min)' },
        ],
        rows: rows.map((r) => ({
          name: r.name,
          code: r.code,
          started: Number(r.started),
          submitted: Number(r.submitted),
          completionRate: Number(r.started) ? round2((Number(r.submitted) / Number(r.started)) * 100) : 0,
          avgScore: r.avg_score === null ? null : round2(r.avg_score),
          highest: r.max_score,
          lowest: r.min_score,
          avgPercentage: r.avg_pct === null ? null : round2(r.avg_pct),
          passRate: Number(r.with_criteria) ? round2((Number(r.passed) / Number(r.with_criteria)) * 100) : null,
          avgTimeMin: r.avg_time === null ? null : round2(r.avg_time / 60),
        })),
        chart: { type: 'bar', x: 'code', series: [{ key: 'avgPercentage', label: 'Avg %' }, { key: 'passRate', label: 'Pass rate %' }] },
      };
    },
  },
  'question-analysis': {
    async build(f) {
      if (!f.examId) throw errors.validation([{ path: 'examId', message: 'Select an exam for question analysis.' }]);
      const { from, to } = range(f);
      const rows = await prisma.$queryRaw<{ qv: string; code: string; type: string; section_key: string; presented: bigint; attempted: bigint; correct: bigint; partial: bigint; incorrect: bigint; avg_time: number | null; content: unknown }[]>`
        SELECT aq.question_version_id AS qv, q.code, q.type, aq.section_key,
          COUNT(*) AS presented,
          COUNT(*) FILTER (WHERE aq.outcome IN ('CORRECT','INCORRECT','PARTIAL')) AS attempted,
          COUNT(*) FILTER (WHERE aq.outcome = 'CORRECT') AS correct,
          COUNT(*) FILTER (WHERE aq.outcome = 'PARTIAL') AS partial,
          COUNT(*) FILTER (WHERE aq.outcome = 'INCORRECT') AS incorrect,
          AVG(aq.time_spent_seconds)::float AS avg_time,
          qv.content
        FROM attempt_questions aq
        JOIN attempts a ON a.id = aq.attempt_id AND a.exam_id = ${f.examId}::uuid AND a.status IN ('SUBMITTED','AUTO_SUBMITTED') AND a.started_at BETWEEN ${from} AND ${to}
        JOIN question_versions qv ON qv.id = aq.question_version_id
        JOIN questions q ON q.id = qv.question_id
        WHERE aq.outcome IS NOT NULL ${f.sectionKey ? Prisma.sql`AND aq.section_key = ${f.sectionKey}` : Prisma.empty} ${f.subjectId ? Prisma.sql`AND q.subject_id = ${f.subjectId}::uuid` : Prisma.empty}
        GROUP BY aq.question_version_id, q.code, q.type, aq.section_key, qv.content`;
      // Discrimination index: upper 27% vs lower 27% of candidates by total score
      const scored = await prisma.$queryRaw<{ attempt_id: string; obtained: number }[]>`
        SELECT r.attempt_id, r.obtained_marks::float AS obtained FROM results r JOIN attempts a ON a.id = r.attempt_id
        WHERE r.exam_id = ${f.examId}::uuid AND r.status = 'EVALUATED' AND a.status IN ('SUBMITTED','AUTO_SUBMITTED') AND a.started_at BETWEEN ${from} AND ${to} ORDER BY obtained DESC`;
      const k = Math.floor(scored.length * 0.27);
      const disc = new Map<string, number>();
      if (k >= 1) {
        const upper = scored.slice(0, k).map((s) => s.attempt_id);
        const lower = scored.slice(-k).map((s) => s.attempt_id);
        const counts = await prisma.$queryRaw<{ qv: string; up: bigint; low: bigint }[]>`
          SELECT question_version_id AS qv,
            COUNT(*) FILTER (WHERE outcome = 'CORRECT' AND attempt_id = ANY(${upper}::uuid[])) AS up,
            COUNT(*) FILTER (WHERE outcome = 'CORRECT' AND attempt_id = ANY(${lower}::uuid[])) AS low
          FROM attempt_questions WHERE attempt_id = ANY(${[...upper, ...lower]}::uuid[]) GROUP BY question_version_id`;
        for (const c of counts) disc.set(c.qv, round2((Number(c.up) - Number(c.low)) / k));
      }
      const versions = await prisma.examVersion.findMany({ where: { examId: f.examId }, select: { snapshot: true } });
      const sectionNames = new Map<string, string>();
      for (const v of versions) for (const s of (v.snapshot as { sections: { key: string; name: string }[] }).sections) sectionNames.set(s.key, s.name);
      const out = rows.map((r) => {
        const presented = Number(r.presented);
        const attempted = Number(r.attempted);
        const correct = Number(r.correct);
        return {
          code: r.code,
          type: r.type,
          section: sectionNames.get(r.section_key) ?? '',
          text: ((r.content as QuestionContent).text ?? '').slice(0, 120),
          presented,
          attempted,
          correct,
          incorrect: Number(r.incorrect),
          partial: Number(r.partial),
          accuracy: attempted ? round2((correct / attempted) * 100) : 0,
          skipRate: presented ? round2(((presented - attempted) / presented) * 100) : 0,
          difficultyIndex: presented ? round2(correct / presented) : 0,
          discrimination: disc.get(r.qv) ?? null,
          avgTimeSec: r.avg_time === null ? null : Math.round(r.avg_time),
        };
      });
      out.sort((a, b) => a.difficultyIndex - b.difficultyIndex);
      return {
        title: 'Question analysis (most difficult first)',
        summary: {
          candidates: scored.length,
          mostDifficult: out.slice(0, 5).map((q) => q.code),
          mostSkipped: [...out].sort((a, b) => b.skipRate - a.skipRate).slice(0, 5).map((q) => q.code),
        },
        columns: [
          { key: 'code', label: 'Question' },
          { key: 'section', label: 'Section' },
          { key: 'type', label: 'Type' },
          { key: 'presented', label: 'Presented' },
          { key: 'attempted', label: 'Attempted' },
          { key: 'correct', label: 'Correct' },
          { key: 'accuracy', label: 'Accuracy %' },
          { key: 'skipRate', label: 'Skip %' },
          { key: 'difficultyIndex', label: 'Difficulty index (p)' },
          { key: 'discrimination', label: 'Discrimination (D)' },
          { key: 'avgTimeSec', label: 'Avg time (s)' },
          { key: 'text', label: 'Question text' },
        ],
        rows: out,
      };
    },
  },
  'section-performance': {
    async build(f) {
      if (!f.examId) throw errors.validation([{ path: 'examId', message: 'Select an exam.' }]);
      return groupStatsReport(f, 'section');
    },
  },
  'subject-performance': {
    async build(f) {
      return groupStatsReport(f, 'subject');
    },
  },
  candidates: {
    async build(f) {
      const { from, to } = range(f);
      const rows = await prisma.$queryRaw<{ name: string; email: string; exam: string; attempts: bigint; best: number | null; latest: number | null; best_pct: number | null }[]>`
        SELECT u.first_name || COALESCE(' ' || u.last_name, '') AS name, u.email, e.name AS exam, COUNT(a.id) AS attempts,
          MAX(r.obtained_marks)::float AS best,
          (SELECT r2.obtained_marks::float FROM attempts a2 JOIN results r2 ON r2.attempt_id = a2.id WHERE a2.user_id = u.id AND a2.exam_id = e.id AND a2.status IN ('SUBMITTED','AUTO_SUBMITTED') ORDER BY a2.attempt_number DESC LIMIT 1) AS latest,
          MAX(r.percentage)::float AS best_pct
        FROM attempts a JOIN users u ON u.id = a.user_id JOIN exams e ON e.id = a.exam_id
        LEFT JOIN results r ON r.attempt_id = a.id AND r.status = 'EVALUATED'
        WHERE a.status IN ('SUBMITTED','AUTO_SUBMITTED') AND a.started_at BETWEEN ${from} AND ${to} ${examFilterSql(f)} ${f.userId ? Prisma.sql`AND u.id = ${f.userId}::uuid` : Prisma.empty}
        GROUP BY u.id, e.id ORDER BY best DESC NULLS LAST LIMIT 5000`;
      return {
        title: 'Candidate performance',
        columns: [{ key: 'name', label: 'Candidate' }, { key: 'email', label: 'Email' }, { key: 'exam', label: 'Exam' }, { key: 'attempts', label: 'Attempts' }, { key: 'best', label: 'Best score' }, { key: 'latest', label: 'Latest score' }, { key: 'bestPct', label: 'Best %' }],
        rows: rows.map((r) => ({ name: r.name, email: r.email, exam: r.exam, attempts: Number(r.attempts), best: r.best, latest: r.latest, bestPct: r.best_pct })),
      };
    },
  },
  orders: {
    permission: 'order.read',
    async build(f) {
      const { from, to } = range(f);
      const rows = await prisma.order.findMany({
        where: { createdAt: { gte: from, lte: to }, ...(f.examId ? { examId: f.examId } : {}), ...(f.userId ? { userId: f.userId } : {}) },
        orderBy: { createdAt: 'desc' },
        include: { exam: { select: { name: true } }, user: { select: { email: true } }, coupon: { select: { code: true } } },
        take: 10000,
      });
      const byStatus: Record<string, number> = {};
      for (const o of rows) byStatus[o.status] = (byStatus[o.status] ?? 0) + 1;
      return {
        title: 'Orders',
        summary: { total: rows.length, ...byStatus },
        columns: [{ key: 'orderNo', label: 'Order' }, { key: 'createdAt', label: 'Date' }, { key: 'email', label: 'Customer' }, { key: 'exam', label: 'Exam' }, { key: 'status', label: 'Status' }, { key: 'subtotal', label: 'Subtotal' }, { key: 'discount', label: 'Discount' }, { key: 'total', label: 'Total' }, { key: 'coupon', label: 'Coupon' }],
        rows: rows.map((o) => ({ orderNo: o.orderNo, createdAt: o.createdAt.toISOString(), email: o.user.email, exam: o.exam.name, status: o.status, subtotal: num(o.subtotal), discount: num(o.discount), total: num(o.total), coupon: o.coupon?.code ?? '' })),
      };
    },
  },
  payments: {
    permission: 'payment.read',
    async build(f) {
      const { from, to } = range(f);
      const rows = await prisma.payment.findMany({
        where: { createdAt: { gte: from, lte: to }, ...(f.examId ? { order: { examId: f.examId } } : {}) },
        orderBy: { createdAt: 'desc' },
        include: { order: { include: { exam: { select: { name: true } }, user: { select: { email: true } } } }, refunds: true },
        take: 10000,
      });
      const ok = rows.filter((p) => p.status === 'SUCCEEDED');
      const failed = rows.filter((p) => p.status === 'FAILED');
      const refunded = rows.flatMap((p) => p.refunds.filter((r) => r.status === 'SUCCEEDED'));
      return {
        title: 'Payments',
        summary: { successful: ok.length, failed: failed.length, refunds: refunded.length, collected: round2(ok.reduce((s, p) => s + num(p.amount), 0)), refunded: round2(refunded.reduce((s, r) => s + num(r.amount), 0)) },
        columns: [{ key: 'createdAt', label: 'Date' }, { key: 'orderNo', label: 'Order' }, { key: 'email', label: 'Customer' }, { key: 'exam', label: 'Exam' }, { key: 'provider', label: 'Provider' }, { key: 'providerPaymentId', label: 'Transaction ID' }, { key: 'status', label: 'Status' }, { key: 'amount', label: 'Amount' }, { key: 'refunded', label: 'Refunded' }, { key: 'failureReason', label: 'Failure reason' }],
        rows: rows.map((p) => ({ createdAt: p.createdAt.toISOString(), orderNo: p.order.orderNo, email: p.order.user.email, exam: p.order.exam.name, provider: p.provider, providerPaymentId: p.providerPaymentId, status: p.status, amount: num(p.amount), refunded: round2(p.refunds.filter((r) => r.status === 'SUCCEEDED').reduce((s, r) => s + num(r.amount), 0)), failureReason: p.failureReason ?? '' })),
      };
    },
  },
  revenue: {
    permission: 'payment.read',
    async build(f) {
      const { from, to } = range(f);
      const byDate = await prisma.$queryRaw<{ day: Date; orders: bigint; gross: number; discount: number }[]>`
        SELECT date_trunc('day', o.paid_at) AS day, COUNT(*) AS orders, SUM(o.subtotal)::float AS gross, SUM(o.discount)::float AS discount
        FROM orders o JOIN exams e ON e.id = o.exam_id
        WHERE o.paid_at BETWEEN ${from} AND ${to} AND o.status IN ('PAID','REFUNDED') ${examFilterSql(f)}
        GROUP BY 1 ORDER BY 1`;
      const refunds = await prisma.$queryRaw<{ day: Date; refunded: number }[]>`
        SELECT date_trunc('day', rf.created_at) AS day, SUM(rf.amount)::float AS refunded FROM refunds rf
        JOIN payments p ON p.id = rf.payment_id JOIN orders o ON o.id = p.order_id JOIN exams e ON e.id = o.exam_id
        WHERE rf.status = 'SUCCEEDED' AND rf.created_at BETWEEN ${from} AND ${to} ${examFilterSql(f)} GROUP BY 1`;
      const byExam = await prisma.$queryRaw<{ name: string; orders: bigint; net: number }[]>`
        SELECT e.name, COUNT(*) AS orders, SUM(o.total)::float AS net FROM orders o JOIN exams e ON e.id = o.exam_id
        WHERE o.paid_at BETWEEN ${from} AND ${to} AND o.status IN ('PAID','REFUNDED') ${examFilterSql(f)} GROUP BY e.id ORDER BY net DESC`;
      const refundBy = new Map(refunds.map((r) => [r.day.toISOString().slice(0, 10), r.refunded]));
      const days = new Set([...byDate.map((d) => d.day.toISOString().slice(0, 10)), ...refundBy.keys()]);
      const rows = [...days].sort().map((d) => {
        const r = byDate.find((x) => x.day.toISOString().slice(0, 10) === d);
        const gross = r?.gross ?? 0;
        const discount = r?.discount ?? 0;
        const refunded = refundBy.get(d) ?? 0;
        return { date: d, orders: Number(r?.orders ?? 0), gross: round2(gross), discount: round2(discount), refunded: round2(refunded), net: round2(gross - discount - refunded) };
      });
      const totals = rows.reduce((s, r) => ({ gross: s.gross + r.gross, discount: s.discount + r.discount, refunded: s.refunded + r.refunded, net: s.net + r.net, orders: s.orders + r.orders }), { gross: 0, discount: 0, refunded: 0, net: 0, orders: 0 });
      return {
        title: 'Revenue',
        summary: { ...Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, round2(v)])), byExam: byExam.map((e) => ({ exam: e.name, orders: Number(e.orders), net: round2(e.net) })) },
        columns: [{ key: 'date', label: 'Date' }, { key: 'orders', label: 'Paid orders' }, { key: 'gross', label: 'Gross' }, { key: 'discount', label: 'Discounts' }, { key: 'refunded', label: 'Refunds' }, { key: 'net', label: 'Net revenue' }],
        rows,
        chart: { type: 'bar', x: 'date', series: [{ key: 'net', label: 'Net revenue' }] },
      };
    },
  },
};

async function groupStatsReport(f: Filters, kind: 'section' | 'subject'): Promise<Report> {
  const { from, to } = range(f);
  const results = await prisma.result.findMany({
    where: {
      status: 'EVALUATED',
      attempt: { status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] }, startedAt: { gte: from, lte: to } },
      ...(f.examId ? { examId: f.examId } : {}),
      ...(f.categoryId ? { exam: { OR: [{ categoryId: f.categoryId }, { category: { parentId: f.categoryId } }] } } : {}),
    },
    select: { sectionStats: true, subjectStats: true },
    take: 50000,
  });
  const agg = new Map<string, { name: string; n: number; pct: number; acc: number; obtained: number; max: number; correct: number; attempted: number }>();
  for (const r of results) {
    const groups = (kind === 'section' ? r.sectionStats : r.subjectStats) as unknown as GroupStats[];
    for (const g of groups) {
      if (kind === 'subject' && f.subjectId && g.key !== f.subjectId) continue;
      if (kind === 'section' && f.sectionKey && g.key !== f.sectionKey) continue;
      const a = agg.get(g.key) ?? { name: g.name, n: 0, pct: 0, acc: 0, obtained: 0, max: 0, correct: 0, attempted: 0 };
      a.n++;
      a.pct += g.percentage;
      a.obtained += g.obtainedMarks;
      a.max += g.maxMarks;
      a.correct += g.correct;
      a.attempted += g.attempted;
      agg.set(g.key, a);
    }
  }
  const rows = [...agg.values()].map((a) => ({ name: a.name, candidates: a.n, avgScore: round2(a.obtained / a.n), avgMax: round2(a.max / a.n), avgPercentage: round2(a.pct / a.n), accuracy: a.attempted ? round2((a.correct / a.attempted) * 100) : 0 }));
  return {
    title: kind === 'section' ? 'Section performance' : 'Subject performance',
    columns: [{ key: 'name', label: kind === 'section' ? 'Section' : 'Subject' }, { key: 'candidates', label: 'Attempts' }, { key: 'avgScore', label: 'Avg score' }, { key: 'avgMax', label: 'Max marks' }, { key: 'avgPercentage', label: 'Avg %' }, { key: 'accuracy', label: 'Accuracy %' }],
    rows,
    chart: { type: 'bar', x: 'name', series: [{ key: 'avgPercentage', label: 'Avg %' }, { key: 'accuracy', label: 'Accuracy %' }] },
  };
}

adminReportsRouter.get('/', requirePermission('report.read'), (req, res) => {
  res.json({
    data: Object.entries(reports)
      .filter(([, r]) => !r.permission || hasPermission(req, r.permission))
      .map(([key]) => key),
  });
});

adminReportsRouter.get('/:report', requirePermission('report.read'), async (req, res) => {
  const def = reports[String(req.params.report)];
  if (!def) throw errors.notFound('Report');
  if (def.permission && !hasPermission(req, def.permission)) throw errors.forbidden();
  const f = filtersSchema.parse(req.query);
  const report = await def.build(f);
  if (f.format === 'csv') {
    if (!hasPermission(req, 'report.export')) throw errors.forbidden();
    const header = report.columns.map((c) => c.label);
    const rows = report.rows.map((r) => Object.fromEntries(report.columns.map((c) => [c.label, r[c.key]])));
    return sendCsv(res, `${req.params.report}-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, header));
  }
  res.json({ data: report });
});

adminDashboardRouter.get('/', requirePermission('admin.access'), async (req, res) => {
  const now = new Date();
  const d7 = new Date(now.getTime() - 7 * 86400_000);
  const d30 = new Date(now.getTime() - 30 * 86400_000);
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const canReport = hasPermission(req, 'report.read');
  const [users, newUsers, activeUsers, examsByStatus, attemptsToday, inProgress, submissions7, avgPct, pendingImports, failedResults, newContacts] = await Promise.all([
    prisma.user.count({ where: { deletedAt: null } }),
    prisma.user.count({ where: { createdAt: { gte: d7 }, deletedAt: null } }),
    prisma.user.count({ where: { lastLoginAt: { gte: d30 }, deletedAt: null } }),
    prisma.exam.groupBy({ by: ['status'], where: { deletedAt: null }, _count: { _all: true } }),
    prisma.attempt.count({ where: { startedAt: { gte: startOfDay } } }),
    prisma.attempt.count({ where: { status: 'IN_PROGRESS' } }),
    prisma.attempt.count({ where: { submittedAt: { gte: d7 }, status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } } }),
    prisma.result.aggregate({ where: { evaluatedAt: { gte: d30 }, status: 'EVALUATED' }, _avg: { percentage: true } }),
    prisma.questionImport.count({ where: { status: 'VALIDATED', expiresAt: { gt: now } } }),
    prisma.result.count({ where: { status: 'FAILED' } }),
    prisma.contactMessage.count({ where: { status: 'NEW' } }),
  ]);
  const series = canReport
    ? await prisma.$queryRaw<{ day: Date; registrations: bigint; attempts: bigint }[]>`
      SELECT d::date AS day,
        (SELECT COUNT(*) FROM users u WHERE u.created_at >= d AND u.created_at < d + interval '1 day') AS registrations,
        (SELECT COUNT(*) FROM attempts a WHERE a.started_at >= d AND a.started_at < d + interval '1 day') AS attempts
      FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d`
    : [];
  const recentAttempts = hasPermission(req, 'attempt.read')
    ? await prisma.attempt.findMany({ orderBy: { startedAt: 'desc' }, take: 8, include: { user: { select: { firstName: true, lastName: true, email: true } }, exam: { select: { name: true } }, result: { select: { obtainedMarks: true, maxMarks: true, status: true } } } })
    : [];
  const recentAudit = hasPermission(req, 'audit.read') ? await prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }) : [];
  let revenue = null;
  if (hasPermission(req, 'payment.read')) {
    const paid = await prisma.order.aggregate({ where: { status: 'PAID', paidAt: { gte: d30 } }, _sum: { total: true }, _count: { _all: true } });
    revenue = { last30Days: num(paid._sum.total ?? 0), paidOrders: paid._count._all };
  }
  res.json({
    data: {
      kpis: {
        users,
        newUsers7d: newUsers,
        activeUsers30d: activeUsers,
        exams: Object.fromEntries(examsByStatus.map((e) => [e.status, e._count._all])),
        attemptsToday,
        inProgress,
        submissions7d: submissions7,
        averagePercentage30d: avgPct._avg.percentage === null ? null : round2(num(avgPct._avg.percentage)),
        pendingImports,
        failedResults,
        newContacts,
      },
      revenue,
      series: series.map((s) => ({ date: s.day.toISOString().slice(0, 10), registrations: Number(s.registrations), attempts: Number(s.attempts) })),
      recentAttempts: recentAttempts.map((a) => ({ id: a.id, user: `${a.user.firstName} ${a.user.lastName ?? ''}`.trim(), email: a.user.email, exam: a.exam.name, status: a.status, startedAt: a.startedAt, score: a.result?.status === 'EVALUATED' ? `${num(a.result.obtainedMarks)}/${num(a.result.maxMarks)}` : null })),
      recentAudit,
    },
  });
});
