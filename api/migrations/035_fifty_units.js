// Units are now ₦1,000,000 each and every package has 50 units (previously 40 at ₦2,000,000).
// Packages still funding (or marked full) that have the old 40 units move to 50 and go back to funding,
// so a store opens only when all 50 are confirmed. Trading and closed packages are left as they are.
// The unit price and units per package saved in Console → Terms & Settings are not changed here: the owner sets them.
exports.up = async (knex) => {
  await knex('packages').whereIn('stage', ['funding', 'full']).where({ units_total: 40 }).update({ units_total: 50, stage: 'funding' });
};
exports.down = async () => {};
