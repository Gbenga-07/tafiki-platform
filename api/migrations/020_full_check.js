// A package is "full" only when every one of its units is paid and confirmed. Any package marked full with
// room left (for example after its units went back to the standard 40) is put back to funding so units can be bought.
exports.up = async (knex) => {
  const full = await knex('packages').where({ stage: 'full' });
  for (const p of full) {
    const r = await knex('holdings').where({ package_id: p.id }).whereIn('status', ['reserved', 'active', 'redeem']).sum({ s: 'units' }).first();
    if ((Number(r && r.s) || 0) < p.units_total) await knex('packages').where({ id: p.id, stage: 'full' }).update({ stage: 'funding' });
  }
};
exports.down = async () => {};
