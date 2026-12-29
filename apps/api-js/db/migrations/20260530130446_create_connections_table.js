/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export function up(knex) {
  return knex.schema.createTable("server_connections", function (table) {
    table.increments("id");
    table.string("dbtype", 250);
    table.string("name", 250);
    table.string("hostname", 250);
    table.string("port", 250).nullable();
    table.string("dbname", 250).nullable();
    table.string("username", 250).nullable();
    table.string("password", 250).nullable();
    table.timestamps();
  });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export function down(knex) {
  return knex.schema.dropTable("server_connections");
}
