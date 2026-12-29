INSERT INTO server_connections(id,user_id,name,dbname,status,dbtype,access_control)
SELECT m.new_id,m.owner,coalesce(c.name,''),coalesce(c.dbname,''),
       CASE WHEN c.deleted_at IS NULL THEN coalesce(c.status,'ACTIVE') ELSE 'ARCHIVED' END,
       c.dbtype,coalesce(c.access_control,0)
FROM js_data_server_connections c JOIN connection_map m ON m.original_id=c.id;
