// Every package has the standard 40 units and opens only when all 40 are confirmed.
// Packages still funding that were set to fewer units go back to 40 (a "full" one goes back to funding).
exports.up = async (knex) => {
  await knex('packages').whereIn('stage', ['funding', 'full']).whereNot({ units_total: 40 }).update({ units_total: 40, stage: 'funding' });
};
exports.down = async () => {};
