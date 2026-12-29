export function up(knex) {
  return knex.schema.alterTable("server_connections", (table) => {
    table.boolean("access_control").notNullable().defaultTo(false);
  });
}

export function down(knex) {
  return knex.schema.alterTable("server_connections", (table) => {
    table.dropColumn("access_control");
  });
}
