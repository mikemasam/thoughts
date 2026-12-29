export function up(knex) {
  return knex.schema.alterTable("server_connections", (table) => {
    table.integer("user_id").nullable().references("id").inTable("users");
  });
}

export function down(knex) {
  return knex.schema.alterTable("server_connections", (table) => {
    table.dropColumn("user_id");
  });
}
