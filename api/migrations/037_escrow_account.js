// The account members pay into: FOODCORE MARTS LIMITED, UBA. A saved setting that still holds the old placeholders
// (or the old placeholder account name) takes the real details. Details the owner typed in the console are left alone.
const REAL = { bank: 'United Bank for Africa (UBA)', accountNumber: '1032072926', accountName: 'FOODCORE MARTS LIMITED' };
exports.up = async (knex) => {
  const row = await knex('settings').where({ key: 'escrow' }).first(); if (!row) return; // nothing saved: the defaults apply
  let v; try { v = JSON.parse(row.value) || {}; } catch { return; }
  const blank = (x) => !x || /^\[.*\]$/.test(String(x).trim());
  if (!blank(v.bank) || !blank(v.accountNumber)) return; // a real account was saved in the console
  await knex('settings').where({ key: 'escrow' }).update({ value: JSON.stringify({ ...v, ...REAL }), updated_at: new Date() });
};
exports.down = async () => {};
