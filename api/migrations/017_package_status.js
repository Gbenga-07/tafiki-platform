// Packages can be suspended (no new units sold; existing stakes carry on) and deleted (soft: hidden, data kept).
exports.up = async (knex) => {
  await knex.schema.alterTable('packages', (t) => {
    t.datetime('suspended_at').nullable(); t.string('suspended_by', 120).nullable(); t.string('suspend_reason', 300).nullable();
    t.datetime('deleted_at').nullable(); t.string('deleted_by', 120).nullable(); t.string('delete_reason', 300).nullable();
  });
};
exports.down = async (knex) => { await knex.schema.alterTable('packages', (t) => { for (const c of ['suspended_at', 'suspended_by', 'suspend_reason', 'deleted_at', 'deleted_by', 'delete_reason']) t.dropColumn(c); }); };
