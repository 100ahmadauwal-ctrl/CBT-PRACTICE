const { startDb, stopDb, models } = require('./helpers');
const { CAPTURE_RETENTION_DAYS } = require('../src/utils/constants');

const { ProctorCapture } = models;
const ttlOf = async () => (await ProctorCapture.collection.indexes()).find((i) => i.key.at === 1 && Object.keys(i.key).length === 1)?.expireAfterSeconds;

beforeAll(startDb);
afterAll(stopDb);

test('exam photos and recordings are kept for two weeks, and an older 60-day rule is brought into line', async () => {
  expect(CAPTURE_RETENTION_DAYS).toBe(14);
  await ProctorCapture.init();
  // As on a database set up before the change: the deletion rule still says 60 days
  await ProctorCapture.collection.dropIndex('at_1');
  await ProctorCapture.collection.createIndex({ at: 1 }, { expireAfterSeconds: 60 * 86400 });
  expect(await ttlOf()).toBe(60 * 86400);

  expect(await ProctorCapture.syncRetention()).toBe('updated');
  expect(await ttlOf()).toBe(14 * 86400);
  expect(await ProctorCapture.syncRetention()).toBe('ok');
});
