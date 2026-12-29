CREATE TEMP TABLE tab_map AS
WITH copies AS (
    SELECT t.id AS original_id, m.owner, m.new_id AS connection_id,
           row_number() OVER (PARTITION BY t.id ORDER BY m.owner) AS copy_number
    FROM js_data_session_tabs t JOIN connection_map m ON m.original_id=t.server_connection_id
)
SELECT original_id, owner, connection_id,
       CASE WHEN copy_number=1 THEN original_id
            ELSE (SELECT max(id) FROM js_data_session_tabs)
                 + row_number() OVER (ORDER BY original_id, owner) END AS new_id
FROM copies;
