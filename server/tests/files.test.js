/**
 * Without Cloudinary, uploaded images are kept in the database so they survive server restarts.
 */
const { startDb, stopDb, clearDb, createUser, login, request, app, models } = require('./helpers');

const { StoredFile } = models;

beforeAll(startDb);
afterAll(stopDb);
beforeEach(clearDb);

// A 1x1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('an uploaded logo is stored in the database, served, and replaced cleanly', async () => {
  await createUser({ name: 'Admin', regNumber: 'ADMIN', role: 'admin' });
  const admin = await login('ADMIN');

  const up = await admin.post('/api/settings/logo').attach('file', PNG, { filename: 'logo.png', contentType: 'image/png' });
  expect(up.status).toBe(200);
  const url = (await request(app).get('/api/settings/public')).body.logoUrl;
  expect(url).toMatch(/^\/api\/files\/[0-9a-f-]{36}\.png$/);

  // Anyone may load it (the login page shows it), with a long browser cache
  const img = await request(app).get(url);
  expect(img.status).toBe(200);
  expect(img.headers['content-type']).toBe('image/png');
  expect(img.headers['cache-control']).toContain('immutable');
  expect(Buffer.compare(img.body, PNG)).toBe(0);

  // A new logo replaces the old file
  await admin.post('/api/settings/logo').attach('file', PNG, { filename: 'logo2.png', contentType: 'image/png' });
  expect(await StoredFile.countDocuments()).toBe(1);
  expect((await request(app).get(url)).status).toBe(404);
});

test('result slips and result lists are printed with their content', async () => {
  const zlib = require('zlib');
  const { resultSlipPdf, resultsPdf } = require('../src/services/exportService');
  // The text drawn on the page, from the PDF's compressed content streams
  const pageText = (pdf) => {
    const parts = [];
    const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
    let m;
    const raw = pdf.toString('latin1');
    while ((m = re.exec(raw))) {
      try {
        parts.push(zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'));
      } catch (e) {
        /* an image stream */
      }
    }
    return parts.join('\n');
  };
  const slip = await resultSlipPdf({
    settings: { schoolName: 'Test School' },
    exam: { title: 'First mock' },
    student: { name: 'Amina Bello', regNumber: 'S1' },
    className: 'SS3 A',
    subjectRows: [{ name: 'Use of English', correct: 40, total: 60, score: 67 }],
    total: 67,
    maxTotal: 100,
    position: 1,
    outOf: 3,
    submittedAt: new Date(),
  });
  const text = pageText(slip);
  // Text is drawn with the Tj/TJ operators; a blank page has none
  expect(text).toMatch(/T[jJ]/);
  expect(slip.toString('latin1')).toMatch(/\/Subtype \/Image/); // the logo

  const list = await resultsPdf({
    schoolName: 'Test School',
    exam: { title: 'First mock', startAt: new Date(), endAt: new Date() },
    subjects: [{ _id: 'eng', code: 'ENG', name: 'Use of English' }],
    rows: [{ position: 1, outOf: 1, regNumber: 'S1', name: 'Amina Bello', className: 'SS3 A', scores: { eng: 67 }, score: 67, submittedAt: new Date() }],
  });
  expect(pageText(list)).toMatch(/T[jJ]/);
});
