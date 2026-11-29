// Keeps the last WhatsApp problem on a chat (for example the 24-hour rule or a number not on Meta's allowed list),
// so the console can show it and the hand-over can be sent again once it is fixed.
exports.up = async (knex) => { await knex.schema.alterTable('chats', (t) => { t.string('wa_error', 300); }); };
exports.down = async (knex) => { await knex.schema.alterTable('chats', (t) => { t.dropColumn('wa_error'); }); };
