// Passport photographs: a small JPEG the website has already cropped and shrunk. Stored as base64, one per member.
const { getDb } = require('../db');
const { HttpError } = require('./util');
const MAX = 200 * 1024; // bytes of image
// every new member must add one; tests register hundreds of members without, unless they ask for the rule
const required = () => process.env.REGISTER_PHOTO === 'required' || (process.env.NODE_ENV !== 'test' && process.env.REGISTER_PHOTO !== 'optional');
function parse(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, 'Add your passport photograph as a JPEG picture.');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 800 || buf[0] !== 0xFF || buf[1] !== 0xD8 || buf[2] !== 0xFF) throw new HttpError(400, 'That passport photograph could not be read. Please choose another picture.');
  if (buf.length > MAX) throw new HttpError(400, 'That passport photograph is too large. Please choose a smaller picture.');
  return buf.toString('base64');
}
async function save(userId, dataUrl) {
  const data = parse(dataUrl); const db = getDb();
  const has = await db('user_photos').where({ user_id: userId }).first('user_id');
  if (has) await db('user_photos').where({ user_id: userId }).update({ data, mime: 'image/jpeg', updated_at: new Date() });
  else await db('user_photos').insert({ user_id: userId, data, mime: 'image/jpeg' });
}
async function get(userId) { const p = await getDb()('user_photos').where({ user_id: userId }).first(); return p ? `data:${p.mime};base64,${p.data}` : null; }
module.exports = { required, parse, save, get, MAX };
