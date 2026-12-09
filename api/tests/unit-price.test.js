// New packages are 50 units of ₦1,000,000. A package that already existed keeps its own price and unit count,
// and everything worked out for it (what a member pays, the payout target, the stock sent) follows that price.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { setup, addAdmin, agent } = require('./helpers');
const { uuid } = require('../src/lib/util');
let app, db, fin, a, uid, oldId, newId;
const buy = (packageId, n) => a.post('/api/holdings').send({ packageId, units: n, signedName: 'Ada Obi', agree: true, method: 'transfer' });
before(async () => {
  ({ app, db } = await setup({ newTerms: true, membershipFee: true }));
  await addAdmin('Super Admin', 'ops@tafiki.com'); fin = agent(app); await fin.post('/api/admin/auth/login').send({ email: 'ops@tafiki.com', password: 'Passw0rd!' });
  a = agent(app); uid = (await a.post('/api/auth/register').send({ role: 'investor', firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', phone: '08031234567', password: 'Secret123', agree: true, agreeTerms: true })).body.user.id;
  await fin.patch('/api/admin/users/' + uid).send({ kycStatus: 'verified' });
  // a package from before the change: 40 units of ₦2,000,000
  oldId = uuid(); await db('packages').insert({ id: oldId, name: 'FOODCORE Mart Bodija', area: 'Bodija', city: 'Ibadan', state: 'Oyo', units_total: 40, unit_price: 2000000 });
});
after(async () => { await db.destroy(); });

test('a new package is 50 units of ₦1,000,000; an existing package keeps 40 units of ₦2,000,000', async () => {
  const t = (await agent(app).get('/api/terms')).body; assert.equal(t.terms.unitPrice, 1000000); assert.equal(t.terms.unitsPerPackage, 50); assert.equal(t.unitPackage.value, 1000000, 'the stock one new unit buys is worth ₦1,000,000');
  const r = await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Agege', area: 'Agege market', city: 'Lagos' }); assert.equal(r.status, 201, JSON.stringify(r.body)); newId = r.body.package.id;
  assert.equal(r.body.package.unitPrice, 1000000); assert.equal(r.body.package.unitsTotal, 50);
  const list = (await agent(app).get('/api/packages')).body.packages; const o = list.find((p) => p.id === oldId), n = list.find((p) => p.id === newId);
  assert.equal(o.unitPrice, 2000000); assert.equal(o.unitsTotal, 40); assert.equal(n.unitPrice, 1000000); assert.equal(n.unitsOpen, 50);
  const mail = await db('emails').where('subject', 'Now open: FOODCORE Mart Agege').first(); assert.match(mail.body_text, /50 units/); assert.match(mail.body_text, /₦1,000,000/);
});

test('what a member pays follows the package: ₦1,000,000 a unit in the new one, ₦2,000,000 in the old one', async () => {
  const n = await buy(newId, 3); assert.equal(n.status, 201, JSON.stringify(n.body)); assert.equal(n.body.checkout.amount, 3050000, '3 units of ₦1,000,000 + the first-year membership fee');
  assert.equal(Number((await db('holdings').where({ id: n.body.holding.id }).first()).amount), 3000000);
  const o = await buy(oldId, 2); assert.equal(o.status, 201, JSON.stringify(o.body)); assert.equal(Number((await db('holdings').where({ id: o.body.holding.id }).first()).amount), 4000000, '2 units of ₦2,000,000');
  assert.equal((await buy(newId, 48)).status, 400, 'only 47 of the 50 units are left'); assert.equal((await buy(oldId, 39)).status, 400, 'only 38 of the 40 units are left');
});

test('the payout target, yearly cap and stock sent follow each package\'s own unit price', async () => {
  const payouts = require('../src/lib/payouts'); const ops = require('../src/lib/ops'); const hs = await db('holdings').select('id', 'package_id');
  await db('holdings').update({ status: 'active', active_since: new Date() }); await db('packages').update({ stage: 'trading', opened_at: new Date() });
  const n = await payouts.calculate(newId, 1e9), o = await payouts.calculate(oldId, 1e9);
  assert.equal(n.unitPrice, 1000000); assert.equal(n.targetPerUnit, 83333); assert.equal(n.perUnit, 83333);
  assert.equal(o.unitPrice, 2000000); assert.equal(o.targetPerUnit, 166667); assert.equal(o.perUnit, 166667);
  assert.equal(hs.length, 2);
  const L = (lines) => Object.fromEntries(lines.map((l) => [l.sku, l.qty]));
  assert.deepEqual(L(await ops.linesForUnits(1, await db('packages').where({ id: newId }).first())), { 'garri-5': 250, 'elubo-5': 100 });
  assert.deepEqual(L(await ops.linesForUnits(1, await db('packages').where({ id: oldId }).first())), { 'garri-5': 500, 'elubo-5': 200 }, 'a ₦2,000,000 unit buys twice the stock of a ₦1,000,000 one');
});

test('the update keeps existing packages at their price and moves saved terms and stock pack to the new figures', async () => {
  await db.migrate.down({ name: '035_package_unit_price.js' }); // back to before this change
  await db('settings').where({ key: 'terms' }).del(); await db('settings').where({ key: 'unit_package' }).del();
  await db('settings').insert({ key: 'terms', value: JSON.stringify({ unitPrice: 2000000, unitsPerPackage: 40, membershipFee: 50000, markup: 0.15 }) });
  await db('settings').insert({ key: 'unit_package', value: JSON.stringify({ items: [{ sku: 'garri-5', name: 'Garri', brand: 'FOODCORE', size: '5 kg', bags: 500, cost: 2000 }, { sku: 'elubo-5', name: 'Elubo (yam flour)', brand: 'FOODCORE', size: '5 kg', bags: 200, cost: 5000 }] }) });
  const amounts = (await db('holdings').orderBy('ref').select('amount')).map((h) => Number(h.amount));
  const unsold = uuid(); await db('packages').insert({ id: unsold, name: 'FOODCORE Mart Unsold', area: 'Agbowo', city: 'Ibadan', state: 'Oyo', units_total: 40 });
  await db.migrate.latest();
  assert.equal(Number((await db('packages').where({ id: unsold }).first()).unit_price), 2000000, 'an existing package with no sales yet keeps ₦2,000,000');
  assert.ok((await db('packages').select('unit_price', 'units_total')).every((p) => Number(p.unit_price) === (p.units_total === 40 ? 2000000 : 1000000)), 'every package keeps the price its units were sold at');
  assert.deepEqual((await db('packages').orderBy('name').select('units_total')).map((p) => p.units_total), [50, 40, 40], 'and its own number of units');
  assert.deepEqual((await db('holdings').orderBy('ref').select('amount')).map((h) => Number(h.amount)), amounts, 'no holding amount is touched');
  const t = JSON.parse((await db('settings').where({ key: 'terms' }).first()).value); assert.equal(t.unitPrice, 1000000); assert.equal(t.unitsPerPackage, 50); assert.equal(t.membershipFee, 50000); assert.equal(t.markup, 0.15);
  const pk = JSON.parse((await db('settings').where({ key: 'unit_package' }).first()).value); assert.deepEqual(pk.items.map((i) => i.bags), [250, 100]);
  const made = await fin.post('/api/admin/packages').send({ name: 'FOODCORE Mart Yaba', area: 'Yaba bus stop', city: 'Lagos', announce: false }); assert.equal(made.body.package.unitPrice, 1000000); assert.equal(made.body.package.unitsTotal, 50);
});

test('the owner can change what a unit carries: numbers, sizes, new products and their pictures', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  const items = [{ sku: 'garri-5', name: 'Garri', brand: 'FOODCORE', size: '5 kg', bags: 200, cost: 2000 }, { sku: 'elubo-5', name: 'Elubo (yam flour)', brand: 'FOODCORE', size: '5 kg', bags: 80, cost: 5000 },
    { sku: 'pk-beans-2', name: 'Honey Beans', brand: 'FOODCORE', size: '2 kg', bags: 50, cost: 4000, img: png }];
  const r = await fin.put('/api/admin/settings/unit-package').send({ items }); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.unitPackage.value, 1000000);
  const pub = (await agent(app).get('/api/terms')).body.unitPackage; assert.equal(pub.items.length, 3);
  const beans = pub.items.find((i) => i.sku === 'pk-beans-2'); assert.equal(beans.size, '2 kg'); assert.equal(beans.bags, 50); assert.equal(beans.img, png, 'the picture reaches the website');
  const ops = require('../src/lib/ops'); const L = Object.fromEntries((await ops.linesForUnits(1, await db('packages').where({ id: newId }).first())).map((l) => [l.sku, l.qty]));
  assert.deepEqual(L, { 'garri-5': 200, 'elubo-5': 80, 'pk-beans-2': 50 }, 'deliveries carry the new product');
  assert.equal((await fin.put('/api/admin/settings/unit-package').send({ items: [{ ...items[0], bags: 199 }, items[1], items[2]] })).status, 400, 'the stock must still add up to the unit price');
  assert.equal((await fin.put('/api/admin/settings/unit-package').send({ items: [items[0], items[1], { ...items[2], img: 'javascript:alert(1)' }] })).status, 400, 'only a real picture is accepted');
  const big = Array.from({ length: 12 }, (_, k) => ({ sku: 'p' + k, name: 'Product ' + k, brand: 'FOODCORE', size: '1 kg', bags: k === 0 ? 890 : 10, cost: 1000, img: 'data:image/png;base64,' + 'A'.repeat(140000) }));
  assert.equal((await fin.put('/api/admin/settings/unit-package').send({ items: big })).status, 200, 'twelve products with pictures fit in one save');
});
