// Copy tidy-up: the saved unit package names elubo as "Elubo (yam flour)", matching the rest of the site.
exports.up = async (knex) => {
  const row = await knex('settings').where({ key: 'unit_package' }).first();
  if (!row) return;
  const v = JSON.parse(row.value);
  if (!Array.isArray(v.items)) return;
  let changed = false;
  for (const i of v.items) if (i.name === 'Elubo (Yam Flour)') { i.name = 'Elubo (yam flour)'; changed = true; }
  if (changed) await knex('settings').where({ key: 'unit_package' }).update({ value: JSON.stringify(v) });
};
exports.down = async () => {};
