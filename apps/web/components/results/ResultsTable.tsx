import TableRow from "./TableRow";
import { TableHeader } from "./TableHeader";
import { useResultState } from "./result.ctx";
import ResultStatusBar from "./ResultStatusBar";

export default function ResultsTableView() {
  const resultState = useResultState((a) => a);
  const result = resultState.result;
  const columns = result.columns;
  const rows = result.rows;
  const affectedRows = result.error ? undefined : result.affected_rows;
  const emptyMessage = result.error
    ? result.message
    : affectedRows == null
      ? "No Results"
      : `${affectedRows.toLocaleString()} ${affectedRows === 1 ? "row" : "rows"} affected`;
  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-auto">
        <table className="w-full text-left text-sm border-collapse mr-80">
          <TableHeader columns={result.columns} />
          <tbody>
            {rows.map((row, i) => (
              <TableRow
                key={row.___$local_key}
                row={row}
                columns={columns}
                rowIndex={i}
                selected={resultState.selection?._map[row.___$local_key]}
              />
            ))}
          </tbody>
        </table>

        {rows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 px-6 text-center flex-1 h-full">
            <span className="material-symbols-outlined text-5xl text-purple-400 dark:text-purple-300 mb-3">
              {affectedRows == null ? "mood_bad" : "check_circle"}
            </span>

            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-xs">
              {emptyMessage}
            </p>
          </div>
        )}
      </div>
      <ResultStatusBar />
    </div>
  );
}
