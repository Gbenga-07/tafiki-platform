const { getDb } = require('../db');
const DEFAULTS = { security: { twofa: false, timeoutMinutes: 60, maxFailures: 5, lockMinutes: 15 }, livechat: { agentNumber: '', mode: 'auto' }, testing: { open: true, spots: 0, notes: '' }, alerts: { emails: 'gbenga@tafiki.com', registrations: true, purchases: true },
  // CMEs: commission on unit capital, a unit bonus every bonusEvery units (extraAt100 stacks more at each 100), smallest payout
  marketers: { commissionPct: 3, repeatPct: 2, overridePct: 0.5, overrideRepeatPct: 0.2, bonusEvery: 50, bonusUnits: 0.5, extraAt100: 0, minPayout: 10000, open: true },
  // HOB, the AI Head of Business: paused stops everything it does. emails blank = the owner alert addresses. briefHour is Lagos time.
  // martTargets and bulkDiscountCapPct are the owner's rules HOB works to; monthlyUnitTarget 0 = not set yet.
  hob: { paused: false, dailyBrief: true, weeklyReport: true, emails: '', briefHour: 7, monthlyUnitTarget: 0, martTargets: { 2027: 25, 2028: 100, 2029: 250 }, bulkDiscountCapPct: 5 } };
async function getSetting(key) { const row = await getDb()('settings').where({ key }).first(); return row ? { ...DEFAULTS[key], ...JSON.parse(row.value) } : { ...DEFAULTS[key] }; }
async function putSetting(key, value) { const db = getDb(); const v = JSON.stringify(value); const ex = await db('settings').where({ key }).first(); if (ex) await db('settings').where({ key }).update({ value: v, updated_at: new Date() }); else await db('settings').insert({ key, value: v }); return value; }
module.exports = { getSetting, putSetting, DEFAULTS };
