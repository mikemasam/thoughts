import type { ResultStateColumn } from "../../lib/types";

interface TableHeaderProps {
  columns: ResultStateColumn[];
}

export function TableHeader({ columns }: TableHeaderProps) {
  if (!columns?.length) return null;
  return (
    <thead className="sticky top-0 z-10">
      <tr>
        <th className="sticky left-0 z-20 border-b border-r border-border border-solid px-3 py-2.5 text-right bg-surface text-xs font-semibold leading-relaxed tracking-wider text-text-dim w-12 select-none">
          #
        </th>
        {columns.map((col) => (
          <th
            key={col.name}
            className="relative whitespace-nowrap border-b border-r border-border border-solid px-2 py-2 text-left bg-surface  text-xs font-semibold leading-relaxed tracking-wider text-text-muted"
          >
            <div className="flex flex-col">
              <span className="text-nowrap font-semibold">{col.name}</span>
              <span className="text-[11px] font-normal leading-none text-text-faint italic">
                {col.typename}
              </span>
            </div>
          </th>
        ))}
      </tr>
    </thead>
  );
}
