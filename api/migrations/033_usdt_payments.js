// USDT as a way to pay for units. The payment stays a manual transfer that Finance confirms; these columns record
// what the member was asked to send (amount, rate, network) and the transaction ID they report.
exports.up = async (knex) => { await knex.schema.alterTable('payments', (t) => { t.string('asset', 12).nullable(); t.decimal('asset_amount', 18, 2).nullable(); t.decimal('asset_rate', 18, 4).nullable(); t.string('asset_network', 12).nullable(); t.string('asset_txid', 120).nullable(); }); };
exports.down = async (knex) => { await knex.schema.alterTable('payments', (t) => { t.dropColumn('asset'); t.dropColumn('asset_amount'); t.dropColumn('asset_rate'); t.dropColumn('asset_network'); t.dropColumn('asset_txid'); }); };
