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

const ordinal = (n) => {
  if (!n) return '';
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};
const INK = '#1a1f1c';
const MUTED = '#5b6660';
const RULE = '#c9d3ce';
const STRIPE = '#f1f6f3';
const BRAND_SOFT = '#e3efe8';

/**
 * Result sheet for every student of an exam (or of one class), printed on A4.
 * The page is portrait for up to five subjects and landscape for more, and the columns are sized
 * to the page width, so the table always fits the paper. The column headings repeat on every page,
 * and every page has the school, the exam and "Page x of y". It ends with subject averages,
 * a key to the subject codes and lines for signatures.
 * settings: { schoolName, motto?, address? } (or just schoolName). rows: as for resultsWorkbook.
 */
function resultsPdf({ schoolName, settings = {}, exam, subjects, rows, className = '' }) {
  const school = settings.schoolName || schoolName || 'School';
  // Only the subjects someone actually wrote get a column
  const used = subjects.filter((s) => rows.some((r) => typeof r.scores[String(s._id)] === 'number'));
  const cols = used.length ? used : subjects;
  const landscape = cols.length > 5;
  const doc = new PDFDocument({
    size: 'A4',
    layout: landscape ? 'landscape' : 'portrait',
    margins: { top: 36, bottom: 48, left: 36, right: 36 },
    bufferPages: true,
    info: { Title: `${exam.title}: result sheet`, Author: school, Subject: 'Examination results' },
  });
  const done = collect(doc);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const printed = formatDateTime(new Date());
  const oneClass = Boolean(className) || new Set(rows.map((r) => r.className)).size <= 1;
  const maxes = new Set(rows.map((r) => r.maxScore).filter(Boolean));
  const sameMax = maxes.size === 1 ? [...maxes][0] : null;

  /* ---------- Letterhead (first page) ---------- */
  const logo = 46;
  doc.image(LOGO, left, 36, { width: logo, height: logo });
  const textX = left + logo + 12;
  doc.font('Helvetica-Bold').fontSize(17).fillColor(BRAND).text(school.toUpperCase(), textX, 38, { width: width - logo - 12 - 190, lineBreak: false, ellipsis: true });
  doc.font('Helvetica-Oblique').fontSize(9).fillColor(MUTED);
  if (settings.motto) doc.text(settings.motto, textX, 58, { width: width - logo - 202, lineBreak: false, ellipsis: true });
  if (settings.address) doc.font('Helvetica').text(settings.address, textX, 70, { width: width - logo - 202, lineBreak: false, ellipsis: true });
  // Document title on the right
  doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text('RESULT SHEET', left + width - 190, 38, { width: 190, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(`Printed ${printed}`, left + width - 190, 56, { width: 190, align: 'right' });
  let y = 36 + logo + 10;
  doc.rect(left, y, width, 2.5).fill(BRAND);
  y += 12;

  /* ---------- Exam details ---------- */
  const details = [
    ['Examination', exam.title],
    ['Date', exam.startAt ? formatDateTime(exam.startAt) : '-'],
    ['Class', className || (oneClass && rows[0]?.className) || 'All classes'],
    ['Subjects', String(cols.length)],
  ];
  const cell = width / details.length;
  details.forEach(([k, v], i) => {
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), left + i * cell, y, { width: cell - 8, characterSpacing: 0.4 });
    doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(v, left + i * cell, y + 10, { width: cell - 8, lineBreak: false, ellipsis: true });
  });
  y += 32;

  /* ---------- Summary figures ---------- */
  const scores = rows.map((r) => r.score).filter((v) => typeof v === 'number');
  const figures = [
    ['Candidates', String(rows.length)],
    ['Highest score', scores.length ? String(Math.max(...scores)) : '-'],
    ['Average score', scores.length ? String(Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)) : '-'],
    ['Lowest score', scores.length ? String(Math.min(...scores)) : '-'],
  ];
  const gap = 8;
  const box = (width - gap * (figures.length - 1)) / figures.length;
  figures.forEach(([k, v], i) => {
    const x = left + i * (box + gap);
    doc.roundedRect(x, y, box, 38, 3).fill(BRAND_SOFT);
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), x + 10, y + 7, { width: box - 20, characterSpacing: 0.4 });
    doc.font('Helvetica-Bold').fontSize(14).fillColor(BRAND).text(v + (k !== 'Candidates' && sameMax && v !== '-' ? ` / ${sameMax}` : ''), x + 10, y + 18, { width: box - 20, lineBreak: false });
  });
  y += 38 + 14;

  /* ---------- Table layout: sized to the page width ---------- */
  const fixed = { pos: 34, reg: landscape ? 80 : 70, cls: oneClass ? 0 : landscape ? 82 : 66, total: 50 };
  if (!oneClass) fixed.clsPos = 50;
  // A sheet for one chosen class ranks within the class first, with the position in the whole exam beside it
  const classSheet = Boolean(className);
  if (classSheet) fixed.overall = 48;
  const fixedWidth = Object.values(fixed).reduce((a, b) => a + b, 0);
  const nameMin = landscape ? 130 : 110;
  const subjectWidth = Math.max(26, Math.min(54, (width - fixedWidth - nameMin) / Math.max(1, cols.length)));
  const nameWidth = width - fixedWidth - subjectWidth * cols.length;
  const columns = [
    { key: 'pos', label: 'Pos.', width: fixed.pos, align: 'center' },
    ...(classSheet ? [{ key: 'overall', label: 'Overall', width: fixed.overall, align: 'center' }] : []),
    { key: 'reg', label: 'Reg. number', width: fixed.reg },
    { key: 'name', label: 'Student name', width: nameWidth },
    ...(oneClass ? [] : [{ key: 'cls', label: 'Class', width: fixed.cls }, { key: 'clsPos', label: 'In class', width: fixed.clsPos, align: 'center' }]),
    ...cols.map((s) => ({ key: String(s._id), label: s.code || s.name.slice(0, 4).toUpperCase(), width: subjectWidth, align: 'center', subject: true })),
    { key: 'total', label: sameMax ? `Total /${sameMax}` : 'Total', width: fixed.total, align: 'center', bold: true },
  ];
  const fontSize = cols.length > 8 || nameWidth < 120 ? 8 : 8.5;
  const rowH = 17;
  const headH = 22;

  const drawHead = (top) => {
    doc.rect(left, top, width, headH).fill(BRAND);
    let x = left;
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#ffffff');
    columns.forEach((c) => {
      doc.text(c.label.toUpperCase(), x + 3, top + 7.5, { width: c.width - 6, height: 9, align: c.align || 'left', ellipsis: true, characterSpacing: 0.3 });
      x += c.width;
    });
    return top + headH;
  };
  const valueOf = (r, c) => {
    if (c.key === 'pos') return ordinal(classSheet ? r.classPosition : r.position);
    if (c.key === 'overall') return r.position ? `${ordinal(r.position)} of ${r.outOf}` : '';
    if (c.key === 'reg') return r.regNumber || '';
    if (c.key === 'name') return r.name || '';
    if (c.key === 'cls') return r.className || '';
    if (c.key === 'clsPos') return ordinal(r.classPosition);
    if (c.key === 'total') return sameMax || !r.maxScore ? String(r.score ?? '') : `${r.score}/${r.maxScore}`;
    const v = r.scores[c.key];
    return typeof v === 'number' ? String(v) : '–';
  };
  const drawRow = (r, top, i) => {
    if (i % 2 === 1) doc.rect(left, top, width, rowH).fill(STRIPE);
    let x = left;
    columns.forEach((c) => {
      const v = valueOf(r, c);
      const faint = c.subject && v === '–';
      doc
        .font(c.bold || c.key === 'name' ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(fontSize)
        .fillColor(faint ? '#9aa59f' : c.bold ? BRAND : INK)
        .text(v, x + 4, top + (rowH - fontSize) / 2 - 0.5, { width: c.width - 8, height: fontSize + 1, align: c.align || 'left', ellipsis: true });
      x += c.width;
    });
    doc.moveTo(left, top + rowH).lineTo(left + width, top + rowH).lineWidth(0.4).strokeColor(RULE).stroke();
    return top + rowH;
  };

  y = drawHead(y);
  if (!rows.length) {
    doc.font('Helvetica').fontSize(10).fillColor(MUTED).text('No submitted scripts yet.', left, y + 10, { width, align: 'center' });
    y += 34;
  }
  rows.forEach((r, i) => {
    if (y + rowH > bottom()) {
      doc.addPage();
      y = drawHead(doc.page.margins.top);
    }
    y = drawRow(r, y, i);
  });

  /* ---------- Subject averages ---------- */
  if (rows.length) {
    if (y + rowH + 2 > bottom()) {
      doc.addPage();
      y = drawHead(doc.page.margins.top);
    }
    doc.rect(left, y, width, rowH + 2).fill(BRAND_SOFT);
    let x = left;
    columns.forEach((c) => {
      let v = '';
      if (c.key === 'name') v = 'Subject average';
      else if (c.subject) {
        const vals = rows.map((r) => r.scores[c.key]).filter((n) => typeof n === 'number');
        v = vals.length ? String(Math.round(vals.reduce((a, b) => a + b, 0) / vals.length)) : '–';
      } else if (c.key === 'total' && scores.length) v = String(Math.round(scores.reduce((a, b) => a + b, 0) / scores.length));
      doc.font('Helvetica-Bold').fontSize(fontSize).fillColor(BRAND).text(v, x + 4, y + (rowH + 2 - fontSize) / 2, { width: c.width - 8, align: c.align || 'left', lineBreak: false });
      x += c.width;
    });
    y += rowH + 2;
  }

  /* ---------- Key, notes and signatures ---------- */
  const key = cols.map((s) => `${s.code || s.name.slice(0, 4).toUpperCase()} = ${s.name}`).join('   ·   ');
  doc.font('Helvetica').fontSize(7.5);
  const keyH = doc.heightOfString(`Subjects: ${key}`, { width });
  const notes = `Each subject is scored out of 100. Positions run from the highest total score; equal totals share a position.${classSheet ? ' Pos. is the position in this class; Overall is the position among everyone who sat the exam.' : ''} "–" means the subject was not written.`;
  const notesH = doc.heightOfString(notes, { width });
  const blockH = 10 + keyH + 4 + notesH + 64;
  if (y + blockH > bottom()) {
    doc.addPage();
    y = doc.page.margins.top;
  } else y += 10;
  doc.fillColor(MUTED).text(`Subjects: ${key}`, left, y, { width });
  y += keyH + 4;
  doc.text(notes, left, y, { width });
  y += notesH + 40;
  const sig = (width - 40) / 3;
  ['Exam officer', 'Principal', 'Date'].forEach((label, i) => {
    const x = left + i * (sig + 20);
    doc.moveTo(x, y).lineTo(x + sig, y).lineWidth(0.6).strokeColor(INK).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(label, x, y + 4, { width: sig });
  });

  /* ---------- Footer on every page ---------- */
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const fy = doc.page.height - 32;
    const pageBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // writing inside the margin must not start a new page
    doc.moveTo(left, fy - 6).lineTo(left + width, fy - 6).lineWidth(0.4).strokeColor(RULE).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
    doc.text(`${school} · ${exam.title} · Result sheet`, left, fy, { width: width * 0.7, lineBreak: false, ellipsis: true });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, left + width * 0.7, fy, { width: width * 0.3, align: 'right', lineBreak: false });
    doc.page.margins.bottom = pageBottom;
  }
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
