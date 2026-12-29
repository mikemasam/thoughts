INSERT INTO session_tabs(id,user_id,server_connection_id,label,dbname,sql,status,created_at,updated_at,deleted_at)
SELECT m.new_id,m.owner,c.id,coalesce(t.label,c.name),coalesce(t.dbname,c.dbname),
       coalesce(t.sql,''),coalesce(t.status,'ACTIVE'),
       coalesce(t.created_at,CURRENT_TIMESTAMP),coalesce(t.updated_at,CURRENT_TIMESTAMP),t.deleted_at
FROM js_data_session_tabs t JOIN tab_map m ON m.original_id=t.id
JOIN server_connections c ON c.id=m.connection_id;
