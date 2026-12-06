// Passport photograph each member uploads at registration. Kept in its own table so member lists stay light.
exports.up = async (knex) => { await knex.schema.createTable('user_photos', (t) => { t.string('user_id', 36).primary(); t.string('mime', 40).notNullable().defaultTo('image/jpeg'); t.specificType('data', knex.client.config.client === 'better-sqlite3' ? 'text' : 'mediumtext').notNullable(); t.timestamp('created_at').defaultTo(knex.fn.now()); t.timestamp('updated_at').defaultTo(knex.fn.now()); }); };
exports.down = async (knex) => { await knex.schema.dropTableIfExists('user_photos'); };
