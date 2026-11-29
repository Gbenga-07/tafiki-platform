// Live chat: members and marts chat with Tafiki support; messages are relayed to the support WhatsApp number
// and replies sent from WhatsApp come back into the chat. A transcript is emailed when a chat closes.
exports.up = async (knex) => {
  await knex.schema.createTable('chats', (t) => {
    t.string('id', 36).primary(); t.string('code', 20).notNullable().unique(); t.string('user_id', 36).notNullable().index();
    t.string('status', 12).notNullable().defaultTo('open'); t.string('topic', 80).nullable();
    t.datetime('created_at', { precision: 3 }).notNullable(); t.datetime('last_at', { precision: 3 }).notNullable();
    t.datetime('closed_at', { precision: 3 }).nullable(); t.string('closed_by', 20).nullable(); t.boolean('transcript_sent').notNullable().defaultTo(false);
    t.index(['status', 'last_at']);
  });
  await knex.schema.createTable('chat_messages', (t) => {
    t.string('id', 36).primary(); t.string('chat_id', 36).notNullable().index(); t.string('sender', 10).notNullable(); // user | agent | system
    t.text('body').notNullable(); t.string('wa_id', 120).nullable().index(); t.string('agent_name', 80).nullable();
    t.datetime('created_at', { precision: 3 }).notNullable(); t.index(['chat_id', 'created_at']);
  });
};
exports.down = async (knex) => { await knex.schema.dropTableIfExists('chat_messages'); await knex.schema.dropTableIfExists('chats'); };
