// Tester programme (tafiki.com/testing): up to 20 testers try Tafiki and leave feedback on each task.
// A tester sees only their own answers through a private link; the Tafiki team sees everything in the console.
exports.up = async (knex) => {
  await knex.schema.createTable('testers', (t) => {
    t.string('id', 36).primary();
    t.string('name', 120).notNullable();
    t.string('email', 190).notNullable().unique();
    t.string('phone', 40);
    t.string('city', 80);
    t.string('device', 60);
    t.string('interest', 20); // member | mart | both
    t.string('token_hash', 64).notNullable().index();
    t.string('status', 12).notNullable().defaultTo('active'); // active | removed
    t.text('overall'); // JSON: final survey
    t.datetime('overall_at');
    t.datetime('created_at').notNullable();
    t.datetime('last_seen_at');
  });
  await knex.schema.createTable('tester_feedback', (t) => {
    t.string('id', 36).primary();
    t.string('tester_id', 36).notNullable().references('testers.id').onDelete('CASCADE');
    t.string('task', 30).notNullable();
    t.string('outcome', 12); // worked | partly | failed | skipped
    t.integer('ease'); // 1-5
    t.text('notes');
    if (/mysql/.test(String(knex.client.config.client))) t.specificType('shot', 'mediumblob'); else t.binary('shot'); // up to 16 MB in MariaDB
    t.string('shot_type', 30);
    t.datetime('updated_at').notNullable();
    t.unique(['tester_id', 'task']);
  });
};
exports.down = async (knex) => { await knex.schema.dropTableIfExists('tester_feedback'); await knex.schema.dropTableIfExists('testers'); };
