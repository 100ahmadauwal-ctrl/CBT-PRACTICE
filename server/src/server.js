/* eslint-disable no-console */
const config = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const createApp = require('./app');
const { startJobs, stopJobs } = require('./jobs');

async function main() {
  await connectDB(config.mongoUri);
  console.log('Connected to MongoDB');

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
