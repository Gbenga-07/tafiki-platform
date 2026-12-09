// Investment terms and the stock each unit buys. Stored in settings, editable from the console.
const { getSetting, putSetting, DEFAULTS } = require('./settings');
// unitPrice and unitsPerPackage are what a NEW package gets. Each package keeps its own price and unit count from the
// day it was added (packages.unit_price, packages.units_total): use priceOf(package) for anything about a package.
DEFAULTS.terms = { unitPrice: 1000000, unitsPerPackage: 50, targetPerCycle: 0.0833333, cycleDays: 90, coverFloor: 1.1, reservePct: 0.1, capPct: 0.35, minHoldMonths: 12, reservationHours: 48, checkoutMinutes: 30, companyPct: 0.101, citRate: 0.3, devLevy: 0.04, membershipFee: 50000, membershipMonths: 12,
  // model figures shown on the website and console ("Where the return comes from"). They do not enter the payout maths.
  markup: 0.15, cyclesPerMonth: 1 };
DEFAULTS.unit_package = { items: [
  { sku: 'garri-5', name: 'Garri', brand: 'FOODCORE', size: '5 kg', bags: 250, cost: 2000 },
  { sku: 'elubo-5', name: 'Elubo (yam flour)', brand: 'FOODCORE', size: '5 kg', bags: 100, cost: 5000 },
] };
DEFAULTS.escrow = { bank: '[Trustee bank]', accountNumber: '[Escrow account no.]', accountName: 'Tafiki Escrow · FOODCORE Units' };
const getTerms = () => getSetting('terms');
const getUnitPackage = () => getSetting('unit_package');
const packValue = (p) => p.items.reduce((a, i) => a + i.bags * i.cost, 0);
// the price of one unit in this package (older packages keep the price they were sold at)
const priceOf = (pkg, terms) => (pkg && Number(pkg.unit_price) > 0 ? Number(pkg.unit_price) : Number(terms.unitPrice));
module.exports = { getTerms, getUnitPackage, packValue, priceOf, putSetting, getSetting };
