import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

function collect(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ''));

export interface CertificatePdfInput {
  siteName: string;
  title: string;
  body: string;
  accentColor: string;
  signatoryName: string | null;
  signatoryTitle: string | null;
  showScore: boolean;
  recipientName: string;
  examName: string;
  obtainedMarks: number;
  maxMarks: number;
  percentage: number;
  issuedAt: Date;
  certificateNo: string;
  verifyUrl: string;
  revoked: boolean;
}

export function renderCertificateBody(body: string, v: CertificatePdfInput) {
  const date = v.issuedAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  return body
    .replace(/\{\{\s*name\s*\}\}/g, v.recipientName)
    .replace(/\{\{\s*exam\s*\}\}/g, v.examName)
    .replace(/\{\{\s*score\s*\}\}/g, fmt(v.obtainedMarks))
    .replace(/\{\{\s*maxScore\s*\}\}/g, fmt(v.maxMarks))
    .replace(/\{\{\s*percentage\s*\}\}/g, fmt(v.percentage))
    .replace(/\{\{\s*date\s*\}\}/g, date)
    .replace(/\{\{\s*certificateNo\s*\}\}/g, v.certificateNo);
}

export async function certificatePdf(v: CertificatePdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `${v.title} – ${v.recipientName}` } });
  const done = collect(doc);
  const W = doc.page.width;
  const H = doc.page.height;
  doc.rect(0, 0, W, H).fill('#ffffff');
  doc.lineWidth(10).strokeColor(v.accentColor).rect(20, 20, W - 40, H - 40).stroke();
  doc.lineWidth(1.5).strokeColor('#cbd5e1').rect(36, 36, W - 72, H - 72).stroke();
  doc.fillColor(v.accentColor).font('Helvetica-Bold').fontSize(14).text(v.siteName.toUpperCase(), 0, 70, { align: 'center', characterSpacing: 3 });
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(38).text(v.title, 0, 100, { align: 'center' });
  doc.font('Helvetica').fontSize(14).fillColor('#475569').text('This is to certify that', 0, 165, { align: 'center' });
  doc.font('Helvetica-Bold').fontSize(30).fillColor('#0f172a').text(v.recipientName, 0, 190, { align: 'center' });
  doc.moveTo(W / 2 - 180, 230).lineTo(W / 2 + 180, 230).lineWidth(1).strokeColor('#94a3b8').stroke();
  doc.font('Helvetica').fontSize(14).fillColor('#334155').text(renderCertificateBody(v.body, v), 110, 250, { align: 'center', width: W - 220, lineGap: 4 });
  if (v.showScore) {
    doc.font('Helvetica-Bold').fontSize(16).fillColor(v.accentColor).text(`Score: ${fmt(v.obtainedMarks)} / ${fmt(v.maxMarks)}   (${fmt(v.percentage)}%)`, 0, 330, { align: 'center' });
  }
  const date = v.issuedAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  doc.font('Helvetica').fontSize(11).fillColor('#475569');
  doc.text(`Date of issue: ${date}`, 80, H - 140);
  doc.text(`Certificate ID: ${v.certificateNo}`, 80, H - 122);
  doc.text(`Verify at: ${v.verifyUrl}`, 80, H - 104, { width: 380 });
  if (v.signatoryName) {
    doc.moveTo(W - 330, H - 128).lineTo(W - 150, H - 128).strokeColor('#94a3b8').stroke();
    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f172a').text(v.signatoryName, W - 340, H - 120, { width: 200, align: 'center' });
    if (v.signatoryTitle) doc.font('Helvetica').fontSize(10).fillColor('#475569').text(v.signatoryTitle, W - 340, H - 104, { width: 200, align: 'center' });
  }
  const qr = await QRCode.toBuffer(v.verifyUrl, { margin: 1, width: 180 });
  doc.image(qr, W - 130, H - 150, { width: 80 });
  if (v.revoked) {
    doc.save().rotate(-25, { origin: [W / 2, H / 2] }).font('Helvetica-Bold').fontSize(90).fillColor('#dc2626').opacity(0.25).text('REVOKED', 0, H / 2 - 50, { align: 'center', width: W }).restore();
  }
  doc.end();
  return done;
}

export interface ScorecardInput {
  siteName: string;
  candidate: string;
  email: string;
  examName: string;
  examCode: string;
  attemptNumber: number;
  submittedAt: Date | null;
  timeTakenSeconds: number;
  summary: { obtainedMarks: number; maxMarks: number; percentage: number; correct: number; incorrect: number; partial: number; unattempted: number; attempted: number; totalQuestions: number; positiveMarks: number; negativeMarks: number; passed: boolean | null };
  sections: { name: string; totalQuestions: number; attempted: number; correct: number; incorrect: number; obtainedMarks: number; maxMarks: number; percentage: number }[];
}

export async function scorecardPdf(v: ScorecardInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Scorecard – ${v.examName}` } });
  const done = collect(doc);
  doc.font('Helvetica-Bold').fontSize(18).fillColor('#1d4ed8').text(v.siteName);
  doc.font('Helvetica').fontSize(10).fillColor('#64748b').text('Candidate Scorecard');
  doc.moveDown();
  doc.font('Helvetica-Bold').fontSize(16).fillColor('#0f172a').text(v.examName);
  doc.font('Helvetica').fontSize(10).fillColor('#475569').text(`Exam code: ${v.examCode}   ·   Attempt #${v.attemptNumber}`);
  doc.moveDown(0.5);
  doc.text(`Candidate: ${v.candidate} (${v.email})`);
  doc.text(`Submitted: ${v.submittedAt ? v.submittedAt.toUTCString() : '-'}   ·   Time taken: ${Math.floor(v.timeTakenSeconds / 60)} min ${v.timeTakenSeconds % 60} s`);
  doc.moveDown();
  const s = v.summary;
  const rows: [string, string][] = [
    ['Score', `${fmt(s.obtainedMarks)} / ${fmt(s.maxMarks)}`],
    ['Percentage', `${fmt(s.percentage)}%`],
    ['Result', s.passed === null ? '—' : s.passed ? 'PASS' : 'FAIL'],
    ['Questions', `${s.totalQuestions} (attempted ${s.attempted}, unattempted ${s.unattempted})`],
    ['Correct / Incorrect / Partial', `${s.correct} / ${s.incorrect} / ${s.partial}`],
    ['Positive marks / Negative marks', `+${fmt(s.positiveMarks)} / −${fmt(s.negativeMarks)}`],
  ];
  for (const [k, val] of rows) {
    const y = doc.y;
    doc.font('Helvetica').fontSize(11).fillColor('#475569').text(k, 50, y, { width: 220 });
    doc.font('Helvetica-Bold').fillColor('#0f172a').text(val, 280, y);
    doc.moveDown(0.3);
  }
  doc.moveDown();
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#0f172a').text('Section-wise performance', 50);
  doc.moveDown(0.5);
  const cols = [50, 220, 290, 350, 410, 480];
  const header = ['Section', 'Qs', 'Attempted', 'Correct', 'Wrong', 'Score'];
  let y = doc.y;
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#334155');
  header.forEach((h, i) => doc.text(h, cols[i], y));
  y += 16;
  doc.font('Helvetica').fillColor('#0f172a');
  for (const sec of v.sections) {
    const cells = [sec.name, String(sec.totalQuestions), String(sec.attempted), String(sec.correct), String(sec.incorrect), `${fmt(sec.obtainedMarks)}/${fmt(sec.maxMarks)}`];
    cells.forEach((c, i) => doc.text(c, cols[i], y, { width: i === 0 ? 165 : 70 }));
    y += 18;
  }
  doc.font('Helvetica').fontSize(8).fillColor('#94a3b8').text(`Generated ${new Date().toUTCString()}`, 50, 780);
  doc.end();
  return done;
}
