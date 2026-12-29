INSERT OR IGNORE INTO chats(id,user_id,session_id,title,status,created_at,updated_at,deleted_at)
SELECT c.id,c.user_id,t.id,c.title,coalesce(c.status,'ACTIVE'),
       coalesce(c.created_at,CURRENT_TIMESTAMP),coalesce(c.updated_at,c.created_at,CURRENT_TIMESTAMP),
       c.deleted_at
FROM js_data_chats c
JOIN tab_map m ON m.original_id=c.session_id AND m.owner=c.user_id
JOIN session_tabs t ON t.id=m.new_id AND t.server_connection_id=m.connection_id AND t.user_id=c.user_id
WHERE c.id IS NOT NULL;
