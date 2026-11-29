// A private, hard-to-guess link to a tidy image and PDF of a chat, so a hand-over to WhatsApp keeps the chat's layout.
// Links stop working 30 days after they are made.
exports.up = async (knex) => { await knex.schema.alterTable('chats', (t) => { t.string('share_token', 48); t.datetime('share_expires'); t.index(['share_token']); }); };
exports.down = async (knex) => { await knex.schema.alterTable('chats', (t) => { t.dropIndex(['share_token']); t.dropColumn('share_token'); t.dropColumn('share_expires'); }); };
