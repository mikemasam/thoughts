/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export function up(knex) {
  return knex.schema.createTable("session_tabs", function (table) {
    table.increments("id");
    table.string("label", 250);
    table.string("server_connection_id", 250);
    table.string("dbname", 250);
    table.text("sql").nullable();
    table.timestamps();
  });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export function down(knex) {
  return knex.schema.dropTable("session_tabs");
}
