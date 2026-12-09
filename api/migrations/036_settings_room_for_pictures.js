// The unit package can now carry a small picture for each product. On MariaDB/MySQL a TEXT column holds
// only 64 KB, so the settings value is widened. SQLite has no such limit and needs no change.
exports.up = async (knex) => {
  const c = knex.client.config.client;
  if (c === 'mysql' || c === 'mysql2') await knex.raw('ALTER TABLE settings MODIFY `value` MEDIUMTEXT');
};
exports.down = async () => {}; // narrowing the column again could cut a saved value short, so it is left wide
