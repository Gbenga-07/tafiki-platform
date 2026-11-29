// A chat handed to the team when WhatsApp's Business API is not set up: the member continues on WhatsApp themselves
// with a ready-filled message to the team's number (wa.me link).
exports.up = async (knex) => { await knex.schema.alterTable('chats', (t) => { t.boolean('wa_direct').notNullable().defaultTo(false); }); };
exports.down = async (knex) => { await knex.schema.alterTable('chats', (t) => { t.dropColumn('wa_direct'); }); };
