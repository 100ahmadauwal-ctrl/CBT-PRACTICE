const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { formatDateTime } = require('../utils/time');
const { buildRemarks, gradeOf } = require('./remarkService');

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
 * Printable result slip for one candidate (A4 portrait): letterhead, candidate details, scores with a
 * grade per subject, positions, and remarks on the areas the candidate should improve.
 * remarks: from buildRemarks (remarkService); when left out, grades are still shown and the remarks
 * panel only has the overall comment.
 */
function resultSlipPdf({ settings, exam, student, className, subjectRows, total, maxTotal, position, outOf, classPosition, classOutOf, submittedAt, remarks }) {
  const school = settings.schoolName || 'School';
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 40, bottom: 40, left: 44, right: 44 },
    info: { Title: `${exam.title}: result slip for ${student.name}`, Author: school, Subject: 'Result slip' },
  });
  const done = collect(doc);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom - 30;
  const r = remarks || buildRemarks({ subjects: subjectRows.map((s, i) => ({ id: i, name: s.name, score: s.score })) });
  const gradeFor = (s) => gradeOf(s.score);

  /* ---------- Letterhead ---------- */
  const logo = 50;
  const top = doc.page.margins.top;
  doc.image(LOGO, left, top, { width: logo, height: logo });
  const textX = left + logo + 12;
  const textW = width - logo - 12 - 150;
  doc.font('Helvetica-Bold').fontSize(17).fillColor(BRAND).text(school.toUpperCase(), textX, top + 3, { width: textW, lineBreak: false, ellipsis: true });
  doc.font('Helvetica-Oblique').fontSize(9).fillColor(MUTED);
  if (settings.motto) doc.text(settings.motto, textX, top + 24, { width: textW, lineBreak: false, ellipsis: true });
  if (settings.address) doc.font('Helvetica').text(settings.address, textX, top + 36, { width: textW, lineBreak: false, ellipsis: true });
  doc.font('Helvetica-Bold').fontSize(14).fillColor(INK).text('RESULT SLIP', left + width - 150, top + 3, { width: 150, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED).text(`Printed ${formatDateTime(new Date())}`, left + width - 150, top + 22, { width: 150, align: 'right' });
  let y = top + logo + 10;
  doc.rect(left, y, width, 2.5).fill(BRAND);
  y += 14;

  /* ---------- Candidate and exam details ---------- */
  const details = [
    ['Name', student.name],
    ['Reg. number', student.regNumber],
    ['Class', className],
    ['Examination', exam.title],
    ['Date written', submittedAt ? formatDateTime(submittedAt) : ''],
    ['Subjects', String(subjectRows.length)],
  ];
  const cell = width / 3;
  details.forEach(([k, v], i) => {
    const x = left + (i % 3) * cell;
    const yy = y + Math.floor(i / 3) * 30;
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), x, yy, { width: cell - 10, characterSpacing: 0.4 });
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(INK).text(v || '-', x, yy + 10, { width: cell - 10, lineBreak: false, ellipsis: true });
  });
  y += 64;

  /* ---------- Summary figures ---------- */
  const figures = [
    ['Total score', `${total} / ${maxTotal}`],
    ['Average', `${r.average}%`],
    ['Position', position ? `${ordinal(position)} of ${outOf}` : '-'],
    ['Position in class', classPosition ? `${ordinal(classPosition)} of ${classOutOf}` : '-'],
  ];
  const gap = 8;
  const box = (width - gap * (figures.length - 1)) / figures.length;
  figures.forEach(([k, v], i) => {
    const x = left + i * (box + gap);
    doc.roundedRect(x, y, box, 42, 3).fill(BRAND_SOFT);
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.toUpperCase(), x + 10, y + 8, { width: box - 20, characterSpacing: 0.4 });
    doc.font('Helvetica-Bold').fontSize(15).fillColor(BRAND).text(v, x + 10, y + 20, { width: box - 20, lineBreak: false, ellipsis: true });
  });
  y += 42 + 18;

  /* ---------- Scores table ---------- */
  const columns = [
    { label: 'Subject', width: width - 300 },
    { label: 'Correct answers', width: 110, align: 'center' },
    { label: 'Score (/100)', width: 90, align: 'center' },
    { label: 'Grade', width: 100, align: 'center' },
  ];
  const headH = 22;
  const rowH = 20;
  doc.rect(left, y, width, headH).fill(BRAND);
  let x = left;
  doc.font('Helvetica-Bold').fontSize(8).fillColor('#ffffff');
  columns.forEach((c) => {
    doc.text(c.label.toUpperCase(), x + 8, y + 7.5, { width: c.width - 16, align: c.align || 'left', characterSpacing: 0.3, lineBreak: false });
    x += c.width;
  });
  y += headH;
  const row = (values, { fill, bold, color } = {}) => {
    if (fill) doc.rect(left, y, width, rowH).fill(fill);
    let cx = left;
    values.forEach((v, i) => {
      const c = columns[i];
      doc
        .font(bold || i === 0 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9.5)
        .fillColor(color || INK)
        .text(v, cx + 8, y + 6, { width: c.width - 16, height: 11, align: c.align || 'left', ellipsis: true });
      cx += c.width;
    });
    doc.moveTo(left, y + rowH).lineTo(left + width, y + rowH).lineWidth(0.4).strokeColor(RULE).stroke();
    y += rowH;
  };
  subjectRows.forEach((s, i) => {
    row([s.name, `${s.correct} of ${s.total}`, String(s.score), gradeFor(s)], { fill: i % 2 === 1 ? STRIPE : null });
  });
  row(['Total', '', `${total} / ${maxTotal}`, gradeOf(r.average)], { fill: BRAND_SOFT, bold: true, color: BRAND });
  y += 8;
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text('Grades: Excellent 70-100 · Very good 60-69 · Good 50-59 · Fair 40-49 · Weak below 40', left, y, { width });
  y += 22;

  /* ---------- Remarks ---------- */
  const lines = [];
  lines.push({ text: r.overall, font: 'Helvetica-Bold', size: 10, color: INK, after: 6 });
  if (r.strongest) lines.push({ text: `Strongest subject: ${r.strongest.name} (${r.strongest.score}, ${r.strongest.grade}).`, size: 9.5, after: 3 });
  r.tips.forEach((t) => lines.push({ text: t, size: 9.5, after: 3 }));
  lines.push({ text: 'AREAS TO IMPROVE', font: 'Helvetica-Bold', size: 8, color: BRAND, before: 8, after: 5, spacing: 0.5 });
  if (!r.improve.length) {
    lines.push({ text: 'No weak area was found in this exam. Well done; keep practising to stay at this level.', size: 9.5 });
  }
  r.improve.forEach((s) => {
    let detail;
    if (s.topics.length) detail = `work on ${s.topics.map((t) => `${t.name} (${t.correct} of ${t.total} correct)`).join('; ')}.`;
    else if (s.hasTopics) detail = 'no single topic stood out as weak; revise the whole syllabus and practise more past questions.';
    else detail = 'revise the whole syllabus and practise more past questions.';
    lines.push({ bullet: true, head: `${s.name} (${s.score}, ${s.grade}): `, text: detail, size: 9.5, after: 4 });
  });

  const pad = 14;
  const innerW = width - pad * 2;
  const measure = (l) => {
    doc.font(l.font || 'Helvetica').fontSize(l.size);
    const w = l.bullet ? innerW - 12 : innerW;
    return (l.before || 0) + doc.heightOfString(l.bullet ? l.head + l.text : l.text, { width: w, characterSpacing: l.spacing || 0 }) + (l.after || 0);
  };
  const panelH = 28 + lines.reduce((h, l) => h + measure(l), 0) + pad - 4;
  if (y + panelH > bottom()) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  doc.roundedRect(left, y, width, panelH, 4).lineWidth(0.8).strokeColor(RULE).stroke();
  doc.rect(left, y, 4, panelH).fill(BRAND);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(BRAND).text('Remarks', left + pad, y + 10);
  let ly = y + 28;
  lines.forEach((l) => {
    ly += l.before || 0;
    if (l.bullet) {
      doc.circle(left + pad + 3, ly + 5, 1.8).fill(BRAND);
      doc.font('Helvetica-Bold').fontSize(l.size).fillColor(INK).text(l.head, left + pad + 12, ly, { width: innerW - 12, continued: true });
      doc.font('Helvetica').fillColor(INK).text(l.text);
      ly = doc.y + (l.after || 0);
    } else {
      doc.font(l.font || 'Helvetica').fontSize(l.size).fillColor(l.color || INK).text(l.text, left + pad, ly, { width: innerW, characterSpacing: l.spacing || 0 });
      ly = doc.y + (l.after || 0);
    }
  });
  y += panelH;

  /* ---------- Footer ---------- */
  const fy = doc.page.height - 34;
  doc.page.margins.bottom = 0; // writing inside the margin must not start a new page
  doc.moveTo(left, fy - 6).lineTo(left + width, fy - 6).lineWidth(0.4).strokeColor(RULE).stroke();
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
  doc.text(`${school} · ${exam.title} · Result slip`, left, fy, { width: width * 0.65, lineBreak: false, ellipsis: true });
  doc.text('Computer-generated result slip', left + width * 0.65, fy, { width: width * 0.35, align: 'right', lineBreak: false });
  doc.end();
  return done;
}

module.exports = { resultsWorkbook, resultsPdf, resultSlipPdf };
