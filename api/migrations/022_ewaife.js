// Ewaife answers live chats first. A chat is in one of three modes:
//   ai            Ewaife is answering
//   confirm_phone Ewaife could not help further; waiting for the person to confirm their WhatsApp number
//   human         handed to the Tafiki team on WhatsApp (and the console)
exports.up = async (knex) => {
  await knex.schema.alterTable('chats', (t) => {
    t.string('mode', 16).notNullable().defaultTo('human'); // chats opened before Ewaife stay with the team
    t.string('wa_phone', 24);
    t.datetime('handed_at', { precision: 3 });
    t.string('handoff_reason', 300);
    t.string('handoff_summary', 600);
    t.datetime('ai_busy_at', { precision: 3 });
    t.integer('ai_turns').notNullable().defaultTo(0);
  });
};
exports.down = async (knex) => {
  await knex.schema.alterTable('chats', (t) => { for (const c of ['mode', 'wa_phone', 'handed_at', 'handoff_reason', 'handoff_summary', 'ai_busy_at', 'ai_turns']) t.dropColumn(c); });
};
