// Private share links for a chat's image and PDF (used when a chat is handed to the team on WhatsApp).
// The token is long and random; links expire after 30 days and are never indexed.
const express = require('express');
const chat = require('../lib/chat');
const r = express.Router();
r.get('/:file', async (req, res) => {
  const m = /^([A-Za-z0-9_-]{20,64})\.(jpg|pdf)$/.exec(req.params.file || '');
  const f = m ? await chat.sharedFile(m[1], m[2]) : null;
  if (!f) return res.status(404).type('text/plain').send('This chat link has expired or does not exist.');
  res.set({ 'Content-Type': f.type, 'Content-Disposition': `inline; filename="${f.name}"`, 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Cross-Origin-Resource-Policy': 'cross-origin' }).send(f.body);
});
module.exports = r;
