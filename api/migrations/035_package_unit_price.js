// The price of a unit now belongs to the package, not to the whole platform.
//  - Every package that exists today keeps the price its units were sold at (₦2,000,000 where none are sold yet)
//    and its own number of units. Nothing about an existing package, holding, payment or payout changes.
//  - Packages added from now on are 50 units of ₦1,000,000. The saved terms and the stock pack for one unit are
//    moved to the new figures only where they still hold the old ones, so a figure the owner has set is kept.
const OLD = 2000000, NEW = 1000000, OLD_UNITS = 40, NEW_UNITS = 50;
exports.up = async (knex) => {
  const row = await knex('settings').where({ key: 'terms' }).first(); let terms = {}; try { terms = row ? JSON.parse(row.value) : {}; } catch (e) { terms = {}; }
  const was = Number(terms.unitPrice) > 0 ? Number(terms.unitPrice) : OLD;
  await knex.schema.alterTable('packages', (t) => { t.decimal('unit_price', 14, 2).nullable(); });
  // an existing package keeps the price its units were actually sold at; one with no sales yet keeps the old price
  // (₦2,000,000, or the console's own figure if the owner had set a different one)
  const keep = was === NEW ? OLD : was;
  for (const p of await knex('packages').select('id')) {
    const h = await knex('holdings').where({ package_id: p.id }).whereNot({ status: 'cancelled' }).where('units', '>', 0).orderBy('created_at').first();
    const sold = h && Number(h.amount) > 0 ? Math.round(Number(h.amount) / Number(h.units)) : 0;
    await knex('packages').where({ id: p.id }).update({ unit_price: sold > 0 ? sold : keep });
  }
  if (row) {
    let ch = false;
    if (terms.unitPrice !== undefined && Number(terms.unitPrice) === OLD) { terms.unitPrice = NEW; ch = true; }
    if (terms.unitsPerPackage !== undefined && Number(terms.unitsPerPackage) === OLD_UNITS) { terms.unitsPerPackage = NEW_UNITS; ch = true; }
    if (ch) await knex('settings').where({ key: 'terms' }).update({ value: JSON.stringify(terms) });
  }
  // the stock one unit buys: a saved pack worth ₦2,000,000 becomes the same mix worth ₦1,000,000 (half the bags)
  const pk = await knex('settings').where({ key: 'unit_package' }).first();
  if (pk) { let p = null; try { p = JSON.parse(pk.value); } catch (e) { p = null; }
    if (p && Array.isArray(p.items) && p.items.length && p.items.reduce((a, i) => a + i.bags * i.cost, 0) === OLD && p.items.every((i) => i.bags % 2 === 0)) {
      p.items = p.items.map((i) => ({ ...i, bags: i.bags / 2 })); await knex('settings').where({ key: 'unit_package' }).update({ value: JSON.stringify(p) }); } }
};
exports.down = async (knex) => { await knex.schema.alterTable('packages', (t) => { t.dropColumn('unit_price'); }); };
