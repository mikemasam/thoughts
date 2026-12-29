import pg from "pg";
import mysql from "mysql2";

export function disablePgTypeParsing() {
  pg.types.setTypeParser(23, (v) => v); // int4
  pg.types.setTypeParser(20, (v) => v); // int8
  pg.types.setTypeParser(1700, (v) => v); // numeric
  pg.types.setTypeParser(700, (v) => v); // float4
  pg.types.setTypeParser(701, (v) => v); // float8
  pg.types.setTypeParser(16, (v) => v); // bool (optional)
  pg.types.setTypeParser(1114, (v) => v); // timestamp
  pg.types.setTypeParser(1184, (v) => v); // timestamptz
  pg.types.setTypeParser(114, (v) => v); // json
  pg.types.setTypeParser(3802, (v) => v); // jsonb
  pg.types.setTypeParser(1082, (v) => v);
  pg.types.setTypeParser(17, (v) => v); // bytea
  pg.types.setTypeParser(1186, (v) => v); // interval
  pg.types.setTypeParser(1083, (v) => v); // time
  pg.types.setTypeParser(602, (v) => v); // path
  pg.types.setTypeParser(604, (v) => v); // polygon
  pg.types.setTypeParser(718, (v) => v); // circle
}
export function getPgTypeName(dataTypeID: number): string {
  switch (dataTypeID) {
    case 16:
      return "boolean";

    case 20:
      return "bigint";

    case 21:
      return "smallint";

    case 23:
      return "integer";

    case 25:
      return "text";

    case 700:
      return "real";

    case 701:
      return "double precision";

    case 1700:
      return "numeric";

    case 1042:
      return "char";

    case 1043:
      return "varchar";

    case 1082:
      return "date";

    case 1114:
      return "timestamp without time zone";

    case 1184:
      return "timestamp with time zone";

    case 1083:
      return "time";

    case 1186:
      return "interval";

    case 114:
      return "json";

    case 3802:
      return "jsonb";

    case 1007:
      return "integer[]";

    case 1016:
      return "int8[]";

    case 1009:
      return "text[]";

    case 1000:
      return "boolean[]";

    case 1005:
      return "smallint[]";

    case 1006:
      return "integer[]";

    case 2950:
      return "uuid";

    default:
      return `unknown(${dataTypeID})`;
  }
}

export function getMysqlTypeName(type: number): string {
  switch (type) {
    case 0:
      return "decimal";

    case 1:
      return "tinyint";

    case 2:
      return "smallint";

    case 3:
      return "int";

    case 4:
      return "float";

    case 5:
      return "double";

    case 6:
      return "null";

    case 7:
      return "timestamp";

    case 8:
      return "bigint";

    case 9:
      return "mediumint";

    case 10:
      return "date";

    case 11:
      return "time";

    case 12:
      return "datetime";

    case 13:
      return "year";

    case 16:
      return "bit";

    case 245:
      return "json";

    case 246:
      return "decimal";

    case 249:
      return "tinyblob";

    case 250:
      return "mediumblob";

    case 251:
      return "longblob";

    case 252:
      return "blob/text";

    case 253:
      return "varchar";

    case 254:
      return "char";

    case 255:
      return "geometry";

    default:
      return `unknown(${type})`;
  }
}
disablePgTypeParsing();
