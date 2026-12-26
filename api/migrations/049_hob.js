// HOB, the AI Head of Business (Console). Two new tables only; nothing else is changed.
// hob_actions: every action HOB prepares for an admin to confirm (first kind: setting up a mart), with who asked,
// who decided and what happened. hob_reports: the daily brief and weekly business report, one per period.
exports.up = async (knex) => {
  if (!(await knex.schema.hasTable('hob_actions'))) await knex.schema.createTable('hob_actions', (t) => {
    t.string('id', 36).primary();
    t.string('kind', 30).notNullable(); // mart_setup
    t.string('status', 12).notNullable().defaultTo('waiting'); // waiting | doing | done | declined | failed | expired
    t.string('summary', 300).notNullable();
    t.text('payload').notNullable(); // JSON: the details the admin gave
    t.text('result'); // JSON: what was created, or the error
    t.string('asked_by', 36).notNullable(); t.string('asked_by_name', 120);
    t.string('decided_by', 36); t.string('decided_by_name', 120); t.datetime('decided_at');
    t.datetime('created_at').notNullable().defaultTo(knex.fn.now());
    t.index(['status']);
  });
  if (!(await knex.schema.hasTable('hob_reports'))) await knex.schema.createTable('hob_reports', (t) => {
    t.string('id', 36).primary();
    t.string('kind', 12).notNullable(); // daily | weekly
    t.string('period', 12).notNullable(); // the Lagos date it covers up to, e.g. 2027-01-04
    t.string('subject', 200).notNullable();
    t.text('figures').notNullable(); // JSON: the figures, read from the database by code
    t.text('priorities'); // JSON: up to three priorities
    t.string('sent_to', 400);
    t.datetime('created_at').notNullable().defaultTo(knex.fn.now());
    t.unique(['kind', 'period']); // one of each per day, even if two jobs run at once
  });
};
exports.down = async (knex) => { await knex.schema.dropTableIfExists('hob_reports'); await knex.schema.dropTableIfExists('hob_actions'); };
