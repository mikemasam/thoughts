use crate::{App, Reply, connections, error, network, ok, sqlite};
use axum::{
    Extension, Json,
    extract::{State, rejection::JsonRejection},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;

#[derive(Deserialize)]
pub struct TreeRequest {
    action: String,
    #[serde(default)]
    params: TreeParams,
}

#[derive(Default, Deserialize)]
struct TreeParams {
    server_connection_id: Option<i64>,
    dbname: Option<String>,
    schema_name: Option<String>,
    table_name: Option<String>,
}

fn preview(engine: &str, schema: &str, table: &str) -> String {
    let quoted = |name: &str| format!("\"{}\"", name.replace('"', "\"\""));
    let target = match engine {
        "postgres" => format!("{}.{}", quoted(schema), quoted(table)),
        "mysql" => format!("`{}`", table.replace('`', "``")),
        _ => quoted(table),
    };
    format!("SELECT * FROM {target} LIMIT 100")
}

fn browse_error(message: String) -> Reply {
    error(400, &message)
}

pub async fn tree(
    State(app): State<App>,
    Extension(user_id): Extension<i64>,
    body: Result<Json<TreeRequest>, JsonRejection>,
) -> Result<Reply, Reply> {
    let Json(TreeRequest { action, params }) =
        body.map_err(|_| error(400, "Invalid tree request"))?;
    if action == "root" {
        let rows = sqlx::query_as::<_, (i64, String, String)>(
            "SELECT id, name, dbtype FROM server_connections
             WHERE user_id = ? AND status = 'ACTIVE' AND dbtype IN ('sqlite','mysql','postgres')
             ORDER BY name, id",
        )
        .bind(user_id)
        .fetch_all(&app.db)
        .await
        .map_err(|_| error(500, "Failed to load connections"))?;
        let items: Vec<_> = rows.into_iter().map(|(id, name, dbtype)| json!({
            "key": id, "type": "server", "label": name,
            "sublabel": if dbtype == "postgres" { "pg" } else { dbtype.as_str() },
            "params": {"server_connection_id": id, "default_connection_id": format!("{id}_tree")}
        })).collect();
        return Ok(ok(json!({"items": items}), "Ok"));
    }

    let id = params
        .server_connection_id
        .ok_or_else(|| error(400, "Missing connection ID"))?;
    let profile = connections::profile(&app, user_id, id).await?;
    let dbname = profile.database_name(params.dbname.as_deref());
    let schema = params.schema_name.as_deref().unwrap_or("public");
    let engine = profile.dbtype.as_str();
    let mut child = json!({
        "server_connection_id": id, "default_connection_id": format!("{id}_tree"), "dbname": dbname
    });
    let new_tab =
        |name: &str, sql: &str| json!({"server_connection_id":id,"dbname":name,"sql":sql});
    let items: Vec<Value> = match action.as_str() {
        "server" => {
            let databases = if engine == "sqlite" {
                vec![profile.dbname.clone()]
            } else {
                network::databases(&profile).await.map_err(browse_error)?
            };
            databases
                .into_iter()
                .map(|name| {
                    let label = if engine == "sqlite" {
                        Path::new(&name)
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or(&name)
                    } else {
                        &name
                    };
                    child["dbname"] = json!(name);
                    json!({
                        "key":name, "type":"database", "sublabel":"db", "label":label,
                        "opts":{"new_tab":new_tab(&name,"")}, "params":child
                    })
                })
                .collect()
        }
        "database" if engine == "postgres" => vec![json!({
            "key":"schemas","type":"schemas","label":"schemas","opts":{"secondary":true},"params":child
        })],
        "schemas" if engine == "postgres" => network::schemas(&profile, dbname)
            .await
            .map_err(browse_error)?
            .into_iter()
            .map(|schema_name| {
                child["schema_name"] = json!(schema_name);
                json!({
                    "key":schema_name, "type":"schema", "label":schema_name,
                    "sublabel":"schema", "params":child
                })
            })
            .collect(),
        "database" | "schema" => {
            let tables = if engine == "sqlite" {
                sqlite::tables(Path::new(dbname)).await
            } else {
                network::tables(&profile, dbname, schema).await
            }
            .map_err(browse_error)?;
            if engine == "postgres" {
                child["schema_name"] = json!(schema);
            }
            tables
                .into_iter()
                .map(|(name, kind)| {
                    let sql = preview(engine, schema, &name);
                    child["table_name"] = json!(name);
                    let label = if kind.eq_ignore_ascii_case("base table") {
                        "table"
                    } else {
                        &kind
                    };
                    json!({
                        "key":name, "type":"table", "label":name, "sublabel":label,
                        "opts":{"new_tab":new_tab(dbname,&sql)}, "params":child
                    })
                })
                .collect()
        }
        "table" => {
            let table = params
                .table_name
                .ok_or_else(|| error(400, "Missing table name"))?;
            let columns = if engine == "sqlite" {
                sqlite::columns(Path::new(dbname), &table).await
            } else {
                network::columns(&profile, dbname, schema, &table).await
            }
            .map_err(browse_error)?;
            child["table_name"] = json!(table);
            columns
                .into_iter()
                .map(|(name, datatype)| {
                    json!({
                        "key":name,"type":"column","label":name,"sublabel":datatype,
                        "opts":{"secondary":true},"params":child
                    })
                })
                .collect()
        }
        "column" => Vec::new(),
        _ => return Err(error(400, "Unknown tree action")),
    };
    Ok(ok(json!({"items": items}), "Ok"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_escapes_database_identifiers() {
        assert_eq!(
            preview("postgres", "a b", "x\"y"),
            r#"SELECT * FROM "a b"."x""y" LIMIT 100"#
        );
        assert_eq!(
            preview("mysql", "", "x`y"),
            "SELECT * FROM `x``y` LIMIT 100"
        );
    }
}
