/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export function up(knex) {
  return knex.schema
    .createTable("chats", function (table) {
      table.string("id", 40).primary();
      table.integer("user_id").notNullable();
      table.integer("session_id").notNullable();
      table.string("title", 250).nullable();
      table.string("status", 250).defaultTo("ACTIVE");
      table.timestamps();
      table.timestamp("deleted_at").nullable();
    })
    .createTable("chat_messages", function (table) {
      table.increments("id").primary();
      table.string("chat_id", 40).notNullable();
      table.text("message_id").notNullable().unique();
      table.string("role", 20).notNullable();
      table.text("parts_json").notNullable();
      table
        .foreign("chat_id", "chat_messages_chat_id_fk")
        .references("id")
        .inTable("chats");
      table.timestamps();
      table.timestamp("deleted_at").nullable();
    });
}

/**
 * @param { import("knex").Knex } knex
 * @returns { Promise<void> }
 */
export function down(knex) {
  return knex.schema.dropTable("chat_messages").dropTable("chats");
}
