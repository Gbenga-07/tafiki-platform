// Timed jobs. Runs inside the API process (one instance). Stage 3 adds delivery stages and audit reminders.
const units = require('./lib/units');
function start() {
  const every = (ms, fn, name) => setInterval(() => fn().catch((e) => console.error('job', name, e.message)), ms);
  const ops = require('./lib/ops');
  every(60 * 1000, units.expireReservations, 'expireReservations');
  every(60 * 1000, ops.autoAdvance, 'autoAdvance');
  // restocks are sent only when an admin approves them (Console > Audit and Reconciliation)
  every(15 * 60 * 1000, ops.auditReminders, 'auditReminders');
  every(5 * 60 * 1000, require('./lib/chat').closeIdle, 'chatIdle');
  // a member or CME who left the Smile ID check unfinished for 24 hours is reminded once
  every(60 * 60 * 1000, require('./lib/kycnudge').run, 'kycNudge');
  // HOB's daily brief and Monday business report to the team (Lagos time; off while HOB is paused)
  every(10 * 60 * 1000, require('./lib/hob').tick, 'hobReports');
  const daily = require('./routes/adminData').dailyBackup; every(60 * 60 * 1000, daily, 'dailyBackup'); setTimeout(() => daily().catch((e) => console.error('job dailyBackup', e.message)), 30 * 1000);
}
module.exports = { start };
