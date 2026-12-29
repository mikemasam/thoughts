export function up(knex) {
  return knex.schema.alterTable("server_connections", (table) => {
    table.string("status").notNullable().defaultTo("ACTIVE");
  });
}

export function down(knex) {
  return knex.schema.alterTable("server_connections", (table) => {
    table.dropColumn("status");
  });
}
