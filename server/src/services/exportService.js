const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { formatDateTime } = require('../utils/time');

const BRAND = '#165E3C';
// The app's logo (same artwork as the web app icons), read once
const LOGO = fs.readFileSync(path.join(__dirname, '../assets/logo.png'));

/**
 * rows: [{ position, outOf, classPosition, classOutOf, regNumber, name, className, scores: { [subjectId]: number|null }, score, submittedAt }]
 * position is among everyone who sat the exam; classPosition is within the student's class.
 */
async function resultsWorkbook({ schoolName, exam, subjects, rows }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = schoolName;
  const ws = wb.addWorksheet('Results', { views: [{ state: 'frozen', ySplit: 4 }] });

  ws.addRow([schoolName]).font = { bold: true, size: 14 };
  ws.addRow([`${exam.title}: results`]).font = { bold: true };
  ws.addRow([`Exported ${formatDateTime(new Date())}`]);

  const header = ['Position', 'Reg. number', 'Name', 'Class', 'Class position', ...subjects.map((s) => s.name), 'Total', 'Submitted'];
  const headerRow = ws.addRow(header);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF165E3C' } };
  });

  rows.forEach((r) => {
    ws.addRow([
      r.position ? `${r.position} of ${r.outOf}` : '',
      r.regNumber,
      r.name,
      r.className,
      r.classPosition ? `${r.classPosition} of ${r.classOutOf}` : '',
      ...subjects.map((s) => (r.scores[String(s._id)] ?? '-')),
      r.score,
      r.submittedAt ? formatDateTime(r.submittedAt) : '',
    ]);
  });

  ws.columns.forEach((col, i) => {
    col.width = i === 2 ? 30 : i === header.length - 1 ? 28 : 14;
  });
  return wb.xlsx.writeBuffer();
}

/** Gathers the PDF into a Buffer. Call doc.end() once everything has been drawn. */
function collect(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

function resultsPdf({ schoolName, exam, subjects, rows }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36 });
  const done = collect(doc);
  const pageBottom = doc.page.height - 50;

  doc.fontSize(15).fillColor(BRAND).text(schoolName, { align: 'left' });
  doc.fontSize(11).fillColor('#222').text(`${exam.title}: results`);
  doc.fontSize(9).fillColor('#555').text(`Exported ${formatDateTime(new Date())}`);
  doc.moveDown(0.8);

  const cols = [
    { label: 'Pos.', width: 45 },
    { label: 'Reg. number', width: 95 },
    { label: 'Name', width: 150 },
    { label: 'Class', width: 85 },
    ...subjects.map((s) => ({ label: s.code || s.name.slice(0, 8), width: 52 })),
    { label: 'Total', width: 50 },
  ];
  const startX = doc.page.margins.left;

  const drawHeader = (y) => {
    let x = startX;
    doc.fontSize(9).fillColor('#000').font('Helvetica-Bold');
    cols.forEach((c) => {
      doc.text(c.label, x, y, { width: c.width - 4 });
      x += c.width;
    });
    doc.moveTo(startX, y + 13).lineTo(x, y + 13).strokeColor('#999').stroke();
    doc.font('Helvetica');
    return y + 18;
  };

  let y = drawHeader(doc.y);
  rows.forEach((r) => {
    if (y > pageBottom) {
      doc.addPage();
      y = drawHeader(doc.page.margins.top);
    }
    const values = [
      r.position ? `${r.position}/${r.outOf}` : '',
      r.regNumber,
      r.name,
      r.className,
      ...subjects.map((s) => String(r.scores[String(s._id)] ?? '-')),
      String(r.score),
    ];
    let x = startX;
    doc.fontSize(9).fillColor('#111');
    values.forEach((v, i) => {
      doc.text(String(v), x, y, { width: cols[i].width - 4, height: 12, ellipsis: true });
      x += cols[i].width;
    });
    y += 15;
  });

  if (!rows.length) doc.fontSize(10).text('No submitted scripts yet.', startX, y);
  doc.end();
  return done;
}

/**
 * Printable result slip for one candidate.
 */
function resultSlipPdf({ settings, exam, student, className, subjectRows, total, maxTotal, position, outOf, classPosition, classOutOf, submittedAt }) {
  const doc = new PDFDocument({ size: 'A5', margin: 40 });
  const done = collect(doc);
  const left = doc.page.margins.left;
  const width = doc.page.width - left * 2;

  // The app logo, centred above the school name
  const logoSize = 34;
  doc.image(LOGO, left + (width - logoSize) / 2, doc.y, { width: logoSize, height: logoSize });
  doc.y += logoSize + 6;
  doc.fontSize(15).fillColor(BRAND).font('Helvetica-Bold').text(settings.schoolName, { align: 'center' });
  if (settings.motto) doc.fontSize(9).fillColor('#444').font('Helvetica-Oblique').text(settings.motto, { align: 'center' });
  if (settings.address) doc.fontSize(9).font('Helvetica').text(settings.address, { align: 'center' });
  doc.moveDown(0.6);
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor(BRAND).lineWidth(1.5).stroke();
  doc.moveDown(0.6);

  doc.fontSize(12).fillColor('#000').font('Helvetica-Bold').text('RESULT SLIP', { align: 'center' });
  doc.fontSize(10).font('Helvetica').text(exam.title, { align: 'center' });
  doc.moveDown(0.8);

  const line = (label, value) => {
    doc.font('Helvetica-Bold').fontSize(10).text(`${label}: `, { continued: true }).font('Helvetica').text(value || '-');
  };
  line('Name', student.name);
  line('Reg. number', student.regNumber);
  line('Class', className);
  line('Date written', submittedAt ? formatDateTime(submittedAt) : '-');
  doc.moveDown(0.8);

  const y0 = doc.y;
  doc.font('Helvetica-Bold').fontSize(10);
  doc.text('Subject', left, y0, { width: width * 0.5 });
  doc.text('Correct', left + width * 0.5, y0, { width: width * 0.25 });
  doc.text('Score (/100)', left + width * 0.75, y0, { width: width * 0.25 });
  doc.moveTo(left, y0 + 14).lineTo(left + width, y0 + 14).strokeColor('#999').lineWidth(0.5).stroke();
  let y = y0 + 20;
  doc.font('Helvetica');
  subjectRows.forEach((s) => {
    doc.text(s.name, left, y, { width: width * 0.5 });
    doc.text(`${s.correct} of ${s.total}`, left + width * 0.5, y, { width: width * 0.25 });
    doc.text(String(s.score), left + width * 0.75, y, { width: width * 0.25 });
    y += 18;
  });
  doc.moveTo(left, y).lineTo(left + width, y).strokeColor('#999').stroke();
  y += 8;
  doc.font('Helvetica-Bold').text('Total', left, y, { width: width * 0.75 });
  doc.text(`${total} / ${maxTotal}`, left + width * 0.75, y, { width: width * 0.25 });
  y += 18;
  if (position) {
    doc.text('Position', left, y, { width: width * 0.75 });
    doc.text(`${position} of ${outOf}`, left + width * 0.75, y, { width: width * 0.25 });
    y += 18;
  }
  if (classPosition) {
    doc.text('Position in class', left, y, { width: width * 0.75 });
    doc.text(`${classPosition} of ${classOutOf}`, left + width * 0.75, y, { width: width * 0.25 });
    y += 18;
  }

  doc.font('Helvetica').fontSize(9).fillColor('#444');
  doc.text('______________________________', left, y + 40);
  doc.text('Exam Officer / Principal', left, y + 54);
  doc.text(`Printed ${formatDateTime(new Date())}`, left, y + 54, { width, align: 'right' });
  doc.end();
  return done;
}

module.exports = { resultsWorkbook, resultsPdf, resultSlipPdf };
