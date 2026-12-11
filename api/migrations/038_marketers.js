// Marketers: people who sell FOODCORE Mart Units for Tafiki. They sign up on their own portal (tafiki.com/cme),
// are approved in the console, and get a personal link (tafiki.com/?m=CODE). Members who join through it are tied to
// the marketer for good. Every confirmed unit purchase by those members earns the marketer a commission (3% of unit
// capital, never the membership fee), and every 50 units sold earns a unit bonus, taken as units or cash.
exports.up = async (knex) => {
  const now3 = String(knex.client.config.client).startsWith('mysql') ? knex.fn.now(3) : knex.fn.now();
  await knex.schema.createTable('marketers', (t) => {
    t.string('id', 36).primary();
    t.string('name', 120).notNullable();
    t.string('email', 190).notNullable().unique();
    t.string('phone', 40).notNullable();
    t.string('city', 80); t.string('state', 60);
    t.string('password_hash', 100).notNullable();
    t.string('code', 12).notNullable().unique(); // MK + 6 letters/digits, used in the link
    t.string('status', 16).notNullable().defaultTo('pending'); // pending | active | suspended | rejected
    t.string('bank_name', 80); t.string('bank_account', 10); t.string('bank_account_name', 120);
    t.text('photo', 'mediumtext'); // passport photograph as a data URL (JPEG up to 200 KB, so more than TEXT holds on MariaDB)
    t.text('how'); // how they plan to sell (from the sign-up form)
    t.boolean('email_verified').notNullable().defaultTo(false);
    t.string('terms_version', 40); t.datetime('agreed_at');
    t.string('decided_by', 36); t.datetime('decided_at'); t.string('decision_note', 200);
    t.datetime('last_login_at');
    t.datetime('created_at', { precision: 3 }).notNullable().defaultTo(now3);
    t.datetime('updated_at').notNullable().defaultTo(knex.fn.now());
    t.index(['status']);
  });
  await knex.schema.alterTable('users', (t) => { t.string('marketer_id', 36).nullable().index(); });
  await knex.schema.createTable('marketer_commissions', (t) => {
    t.string('id', 36).primary();
    t.string('marketer_id', 36).notNullable().index();
    t.string('user_id', 36).notNullable().index(); // the member who bought
    t.string('holding_id', 36).notNullable(); t.string('holding_ref', 24);
    t.string('payment_id', 36).notNullable().unique(); // one commission per confirmed payment
    t.integer('units').notNullable(); t.bigInteger('purchase').notNullable(); // unit capital only
    t.decimal('pct', 6, 3).notNullable(); t.bigInteger('amount').notNullable();
    t.string('status', 12).notNullable().defaultTo('earned'); // earned | requested | paid | void
    t.string('payout_id', 36).nullable().index();
    t.datetime('created_at', { precision: 3 }).notNullable().defaultTo(now3);
  });
  await knex.schema.createTable('marketer_bonuses', (t) => {
    t.string('id', 36).primary();
    t.string('marketer_id', 36).notNullable().index();
    t.integer('milestone').notNullable(); // units sold that reached it: 50, 100, 150 …
    t.decimal('bonus_units', 8, 2).notNullable(); t.bigInteger('value').notNullable(); // value at the unit price of the day
    t.string('choice', 8).nullable(); // unit | cash
    t.string('status', 12).notNullable().defaultTo('earned'); // earned | chosen | fulfilled
    t.datetime('chosen_at'); t.string('fulfilled_by', 36); t.datetime('fulfilled_at'); t.string('note', 200);
    t.datetime('created_at', { precision: 3 }).notNullable().defaultTo(now3);
    t.unique(['marketer_id', 'milestone']);
  });
  await knex.schema.createTable('marketer_payouts', (t) => {
    t.string('id', 36).primary();
    t.string('marketer_id', 36).notNullable().index();
    t.bigInteger('amount').notNullable();
    t.string('status', 12).notNullable().defaultTo('requested'); // requested | paid | rejected
    t.string('reference', 80); t.string('reason', 200);
    t.string('decided_by', 36); t.datetime('decided_at');
    t.datetime('created_at', { precision: 3 }).notNullable().defaultTo(now3);
  });
};
exports.down = async (knex) => {
  await knex.schema.dropTableIfExists('marketer_payouts');
  await knex.schema.dropTableIfExists('marketer_bonuses');
  await knex.schema.dropTableIfExists('marketer_commissions');
  await knex.schema.alterTable('users', (t) => { t.dropIndex(['marketer_id']); t.dropColumn('marketer_id'); });
  await knex.schema.dropTableIfExists('marketers');
};
