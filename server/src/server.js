/* eslint-disable no-console */
const config = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const createApp = require('./app');
const { startJobs, stopJobs } = require('./jobs');
const { ProctorCapture } = require('./models');
const { CAPTURE_RETENTION_DAYS } = require('./utils/constants');

async function main() {
  await connectDB(config.mongoUri);
  console.log('Connected to MongoDB');
  // Keep the automatic deletion of exam camera photos and recordings in step with the setting
  ProctorCapture.syncRetention()
    .then((r) => r === 'updated' && console.log(`Exam photos and recordings are now deleted after ${CAPTURE_RETENTION_DAYS} days`))
    .catch((err) => console.error('Could not update the deletion time of exam photos:', err.message));

  const app = createApp();
  const server = app.listen(config.port, () => console.log(`API listening on port ${config.port}`));

  if (config.enableJobs) {
    startJobs();
    console.log('Background jobs started');
  }

  const shutdown = async (signal) => {
    console.log(`${signal} received, shutting down`);
    stopJobs();
    server.close(async () => {
      await disconnectDB();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Failed to start the server:', err);
  process.exit(1);
});
