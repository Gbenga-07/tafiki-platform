// Phones that have the Tafiki Foodcore app and agreed to notifications: one row per device.
exports.up = async (knex) => {
  if (await knex.schema.hasTable('push_devices')) return;
  await knex.schema.createTable('push_devices', (t) => {
    t.string('id', 40).primary();
    t.string('user_id', 40).notNullable().index();
    t.string('platform', 10).notNullable(); // 'ios' | 'android'
    t.string('token', 400).notNullable().unique();
    t.dateTime('created_at').notNullable();
    t.dateTime('last_seen_at').notNullable();
  });
};
exports.down = async (knex) => { await knex.schema.dropTableIfExists('push_devices'); };
