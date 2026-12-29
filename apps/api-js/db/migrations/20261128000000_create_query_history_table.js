/** @param {import("knex").Knex} knex */
export function up(knex) {
  return knex.schema.createTable("query_history", (table) => {
    table.increments("id");
    table.integer("user_id").notNullable();
    table.text("tab_id").notNullable();
    table.text("sql").notNullable();
    table.integer("server_connection_id").notNullable();
    table.text("connection_id").notNullable();
    table.text("dbname").notNullable();
    table.bigInteger("submitted_at_ms").notNullable();
    table.text("status").notNullable();
    table.text("error_message").nullable();
    table.index(["user_id", "tab_id", "id"]);
  });
}

/** @param {import("knex").Knex} knex */
export function down(knex) {
  return knex.schema.dropTable("query_history");
}
