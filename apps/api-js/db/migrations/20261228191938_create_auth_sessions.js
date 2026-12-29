/** @param {import("knex").Knex} knex */
export function up(knex) {
  return knex.schema.createTable("auth_sessions", (table) => {
    table.increments("id");
    table.integer("user_id").notNullable().references("users.id").onDelete("CASCADE");
    table.string("token_hash", 64).notNullable();
    table.text("wrapped_umk").notNullable();
    table.timestamps(true, true);
    table.timestamp("deleted_at").nullable();
  });
}

/** @param {import("knex").Knex} knex */
export function down(knex) {
  return knex.schema.dropTable("auth_sessions");
}
