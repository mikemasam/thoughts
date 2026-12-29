-- Rebuild the same mapping on upgrades, even if users signed up after import.
-- Shared network connections get one copy per original user.
CREATE TEMP TABLE connection_map AS
WITH owners AS (
    SELECT c.id AS original_id, u.id AS owner,
           row_number() OVER (PARTITION BY c.id ORDER BY u.id) AS copy_number
    FROM js_data_server_connections c JOIN js_data_users u
      ON u.id=c.user_id OR (c.user_id IS NULL AND c.dbtype IN ('postgres','mysql'))
)
SELECT original_id, owner,
       CASE WHEN copy_number=1 THEN original_id
            ELSE (SELECT max(id) FROM js_data_server_connections)
                 + row_number() OVER (ORDER BY original_id, owner) END AS new_id
FROM owners;
