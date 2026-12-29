-- Match both the imported owner and connection ID. Local edits always take precedence.
INSERT OR IGNORE INTO network_connections(server_connection_id,hostname,port,username,password)
SELECT m.new_id, c.hostname,
       CASE WHEN CAST(c.port AS INTEGER) BETWEEN 1 AND 65535 THEN CAST(c.port AS INTEGER)
            WHEN c.dbtype='postgres' THEN 5432 ELSE 3306 END,
       c.username, coalesce(c.password,'')
FROM js_data_server_connections c
JOIN temp.connection_map m ON m.original_id=c.id
JOIN server_connections s ON s.id=m.new_id AND s.user_id=m.owner AND s.dbtype=c.dbtype
WHERE c.dbtype IN ('postgres','mysql') AND c.hostname <> '' AND c.username <> '';
DROP TABLE temp.connection_map;
