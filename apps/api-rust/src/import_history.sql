INSERT INTO query_history(id,user_id,tab_id,sql,server_connection_id,connection_id,dbname,
                          submitted_at_ms,status,error_message,created_at,updated_at,deleted_at)
SELECT h.id,h.user_id,coalesce(t.new_id,h.tab_id),h.sql,coalesce(c.new_id,h.server_connection_id),
       h.connection_id,h.dbname,h.submitted_at_ms,h.status,h.error_message,
       coalesce(h.created_at,CURRENT_TIMESTAMP),coalesce(h.updated_at,CURRENT_TIMESTAMP),h.deleted_at
FROM js_data_query_history h JOIN users u ON u.id=h.user_id
LEFT JOIN connection_map c ON c.owner=h.user_id AND c.original_id=h.server_connection_id
LEFT JOIN tab_map t ON t.owner=h.user_id AND CAST(t.original_id AS TEXT)=h.tab_id;
