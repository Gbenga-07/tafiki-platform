// Adding a package (one per FOODCORE Mart). Used by the console form (Console > Packages) and by HOB's mart set-up,
// so both follow exactly the same rules.
const { z } = require('zod');
const { getDb } = require('../db');
const { uuid, bad } = require('./util');
const { getTerms } = require('./terms');
const activity = require('./activity');

const Pkg = z.object({ name: z.string().trim().regex(/^FOODCORE\s+\S/i, 'Package names start with FOODCORE.').max(120), area: z.string().trim().min(3).max(160), city: z.string().trim().min(2).max(80), state: z.string().trim().max(40).optional(), route: z.string().trim().max(80).optional(), targetOpen: z.string().trim().max(40).optional(), unitsTotal: z.number().int().optional(), announce: z.boolean().optional(), storeUserId: z.string().max(36).optional() });

// Checks that do not write anything. Throws a 400 with the reason.
async function check(d) {
  const t = await getTerms();
  if (d.unitsTotal !== undefined && d.unitsTotal !== t.unitsPerPackage) throw bad(`Every package has ${t.unitsPerPackage} units.`);
  if (d.storeUserId) { // a mart chosen from the list: it must be open and not already funding or trading a package
    const st = await getDb()('users').where({ id: d.storeUserId, role: 'retailer' }).first();
    if (!st || st.status === 'closed' || st.deleted) throw bad('That FOODCORE Mart account was not found.');
    const busy = await getDb()('packages').where({ store_user_id: st.id }).whereNull('deleted_at').whereIn('stage', ['funding', 'full', 'trading']).first();
    if (busy) throw bad(`${st.shop || 'This mart'} already has a package (${busy.name}) in ${busy.stage === 'trading' ? 'trading' : 'funding'}.`);
  }
  return t;
}

// Returns { pkg, mart: { id, name, created }, told: { members, cmes } }. announce:false adds it without emailing anyone.
async function create(d, actor, opts = {}) {
  const t = await check(d); const id = uuid();
  await getDb()('packages').insert({ id, name: d.name, area: d.area, city: d.city, state: d.state || 'Oyo', route: d.route || null, target_open: d.targetOpen || null, units_total: t.unitsPerPackage, unit_price: t.unitPrice, store_user_id: d.storeUserId || null });
  await activity.log(actor, 'package.created', { type: 'package', id }, { name: d.name, ...(opts.via ? { via: opts.via } : {}) });
  const made = await require('./marts').ensureMart(getDb(), await getDb()('packages').where({ id }).first());
  if (made.created) await activity.log(actor, 'mart.auto_created', { type: 'user', id: made.store.id }, { package: id, shop: made.store.shop });
  // a new package is open for funding straight away: tell every member once, unless told not to
  const told = opts.announce === false ? { members: 0, cmes: 0 } : await require('./announce').announceCounts(id, actor);
  const pkg = await getDb()('packages').where({ id }).first();
  return { pkg, mart: { id: made.store.id, name: made.store.shop, created: made.created }, told };
}
module.exports = { Pkg, check, create };
