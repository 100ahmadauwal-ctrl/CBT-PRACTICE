const cron = require('node-cron');
const { runExamJobs } = require('./examJobs');

let running = false;
let task = null;

function startJobs(logger = console) {
  // Every minute: auto-submit expired scripts, then release results that are due
  task = cron.schedule('* * * * *', async () => {
    if (running) return;
    running = true;
    try {
      const r = await runExamJobs();
      if (r.submitted || r.mocks || r.released) {
        logger.log(`[jobs] auto-submitted ${r.submitted} exam script(s), marked ${r.mocks} mock(s), released ${r.released} exam result(s)`);
      }
    } catch (err) {
      logger.error('[jobs] exam job failed:', err.message);
    } finally {
      running = false;
    }
  });
  return task;
}

function stopJobs() {
  if (task) task.stop();
}

module.exports = { startJobs, stopJobs };
