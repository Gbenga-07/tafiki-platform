// Admin roles and the areas each can change. Every role can view everything.
const GROUPS = {
  members: 'Member Services', payments: 'Payments', packages: 'Packages', logistics: 'Logistics',
  audit: 'Audit', payouts: 'Payouts', settings: 'Settings',
};
const ROLES = {
  'Super Admin': Object.keys(GROUPS),
  'Operations Manager': ['members', 'packages', 'logistics', 'audit'],
  'Finance Officer': ['payments', 'audit', 'payouts'],
  'Logistics Officer': ['logistics'],
  'Member Services': ['members'],
  Auditor: ['audit'],
  Admin: [], // view only
  // For testing: can change everything except Settings, and cannot see Terms and Settings at all.
  'Admin 2': Object.keys(GROUPS).filter((g) => g !== 'settings'),
};
const can = (role, group) => (ROLES[role] || []).includes(group);
// Roles that may not see Terms and Settings (terms, administrators, sign-in security, live chat set-up, platform data).
const NO_SETTINGS = new Set(['Admin 2']);
const HIDDEN = [/^\/settings\/terms/, /^\/admins(\/|$)/, /^\/livechat/, /^\/data\//, /^\/alerts/, /^\/hob\/settings/];
const hidesSettings = (role) => NO_SETTINGS.has(role);
module.exports = { GROUPS, ROLES, can, hidesSettings, HIDDEN };
