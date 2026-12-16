// Passwords are hashed with bcrypt (12 rounds). The native "bcrypt" library hashes off the main thread, so many
// people signing in at once do not freeze the site; if it cannot be installed, "bcryptjs" is used instead.
// Both read and write the same hashes, so accounts work whichever one is running.
let bcrypt, NATIVE = false;
try { bcrypt = require('bcrypt'); NATIVE = true; } catch (e) { bcrypt = require('bcryptjs'); }
const ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 12;
const DUMMY = '$2b$12$invalidinvalidinvalidinuOZ5h3hSmD9t1Y5yH6oR0p3iQWq2bG2';
const hash = (p) => bcrypt.hash(String(p), ROUNDS);
const verify = async (p, h) => { try { return await bcrypt.compare(String(p || ''), h || DUMMY); } catch (e) { return false; } };
// At least 8 characters with a letter and a number.
const strongEnough = (p) => typeof p === 'string' && p.length >= 8 && /[A-Za-z]/.test(p) && /\d/.test(p);
module.exports = { hash, verify, strongEnough, native: () => NATIVE };
