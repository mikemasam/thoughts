-- Keep the original message order while leaving any existing Rust rows in place.
INSERT OR IGNORE INTO chat_messages(id,chat_id,message_id,role,parts_json,created_at,updated_at,deleted_at)
SELECT msg.id + (SELECT coalesce(max(id),0) FROM chat_messages),
       msg.chat_id,msg.message_id,msg.role,msg.parts_json,
       coalesce(msg.created_at,CURRENT_TIMESTAMP),coalesce(msg.updated_at,msg.created_at,CURRENT_TIMESTAMP),
       msg.deleted_at
FROM js_data_chat_messages msg
JOIN js_data_chats c ON c.id=msg.chat_id
JOIN tab_map m ON m.original_id=c.session_id AND m.owner=c.user_id
JOIN chats live ON live.id=c.id AND live.user_id=c.user_id AND live.session_id=m.new_id
ORDER BY msg.id;
