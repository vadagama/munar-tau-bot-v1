import { Fragment, useState, type CSSProperties, type HTMLAttributes, type Key, type ReactNode } from "react";
import { ScrollBoundary, Button, LoadingPlaceholder, Table as TableSurface, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@munar/ui";
import { Tooltip } from "radix-ui";

export type SortOrder = "ascend" | "descend" | null;
export interface ColumnType<T> {
  key?: Key;
  title?: ReactNode;
  dataIndex?: string | number | readonly (string | number)[];
  width?: CSSProperties["width"];
  align?: CSSProperties["textAlign"];
  ellipsis?: boolean;
  /** A dedicated row-actions column, kept visible at the right edge. */
  rowActions?: true;
  // Columns can select different value types, including nested and computed fields.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render?: (value: any, record: T, index: number) => ReactNode;
  sorter?: (a: T, b: T, order?: SortOrder) => number;
  sortOrder?: SortOrder;
}
export type ColumnsType<T> = ColumnType<T>[];
export type TableColumnsType<T> = ColumnsType<T>;
export interface TableProps<T> {
  columns?: ColumnType<T>[];
  dataSource?: readonly T[];
  rowKey?: string | ((row: T, index: number) => Key);
  onRow?: (row: T, index: number) => HTMLAttributes<HTMLTableRowElement>;
  batchSize?: number;
  onLoadMore?: () => void;
  loadMoreFailed?: boolean;
  expandable?: { expandedRowRender: (row: T) => ReactNode };
  locale?: { emptyText?: ReactNode };
  loading?: boolean;
  showHeader?: boolean;
  className?: string;
  size?: "middle" | "small";
  tableLayout?: CSSProperties["tableLayout"];
  scroll?: { x?: number | string };
}

function cellValue<T>(column: ColumnType<T>, row: T, index: number) {
  const path = Array.isArray(column.dataIndex) ? column.dataIndex : [column.dataIndex];
  const value = path.reduce<unknown>((part, name) => part == null ? undefined : (part as Record<string, unknown>)[String(name)], row);
  return column.render ? column.render(value, row, index) : value as ReactNode;
}


export function Table<T extends object>({ columns = [], dataSource = [], rowKey = "key", onRow, batchSize = 20, onLoadMore, loadMoreFailed, expandable,
  locale, loading, showHeader = true, className, size, tableLayout, scroll }: TableProps<T>) {
  const [limit, setLimit] = useState(batchSize);
  const [sort, setSort] = useState<{ key?: Key; order: SortOrder }>({ order: null });
  const [expanded, setExpanded] = useState<Key[]>([]);
  const columnKey = (column: ColumnType<T>, index: number) => column.key ?? String(column.dataIndex ?? index);
  const sortedColumn = columns.find((column, i) => column.sortOrder || (sort.order && columnKey(column, i) === sort.key));
  const order = sortedColumn?.sortOrder ?? sort.order;
  const sorted = sortedColumn?.sorter && order
    ? [...dataSource].sort((a, b) => sortedColumn.sorter!(a, b, order) * (order === "ascend" ? 1 : -1))
    : dataSource;
  const rows = sorted.slice(0, limit);
  const reveal = rows.length < sorted.length ? () => setLimit(limit + batchSize) : onLoadMore;
  function sortBy(column: ColumnType<T>, index: number) {
    if (!column.sorter) return;
    const key = columnKey(column, index);
    const next = key !== sort.key || !order ? "ascend" : order === "ascend" ? "descend" : null;
    setSort({key, order: next});
    setLimit(batchSize);
  }
  return <Tooltip.Provider delayDuration={400}>
  <div aria-busy={loading || undefined} className={className}>
    <TableSurface className="ui-data-table" data-density={size} style={{ minWidth: scroll?.x, tableLayout }}>
      {showHeader && <TableHeader><TableRow>{expandable && <TableHead aria-label="Подробности" />}
        {columns.map((column, i) => <TableHead key={columnKey(column, i)} data-row-actions={column.rowActions || undefined}
          style={{ width: column.width, textAlign: column.align }}
          aria-sort={column === sortedColumn && order ? (order === "ascend" ? "ascending" : "descending") : undefined}
          onClick={column.sorter ? () => sortBy(column, i) : undefined}>
          {column.sorter ? <button type="button" className="ui-sort">{column.title}
            <span aria-hidden>{column === sortedColumn && order ? (order === "ascend" ? "↑" : "↓") : "↕"}</span>
          </button> : column.title}
        </TableHead>)}
      </TableRow></TableHeader>}
      <TableBody>
        {loading && !rows.length && <TableRow><TableCell colSpan={Math.max(1, columns.length + Number(!!expandable))}>
          <LoadingPlaceholder label="Загрузка таблицы" />
        </TableCell></TableRow>}
        {!rows.length && !loading && <TableRow><TableCell colSpan={columns.length + Number(!!expandable)} className="ui-empty-cell">{locale?.emptyText ?? "Нет данных"}</TableCell></TableRow>}
        {rows.map((row, index) => {
          const key = typeof rowKey === "function" ? rowKey(row, index) : (row as Record<string, Key>)[rowKey] ?? index;
          const isOpen = expanded.includes(key);
          return <Fragment key={key}><TableRow {...onRow?.(row, index)}>{expandable && <TableCell><Button variant="outline" size="icon-sm"
            aria-label={isOpen ? "Свернуть запись" : "Развернуть запись"} aria-expanded={isOpen}
            onClick={() => setExpanded(keys => keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key])}>{isOpen ? "−" : "+"}</Button></TableCell>}
            {columns.map((column, i) => <TableCell key={columnKey(column, i)} data-row-actions={column.rowActions || undefined}
              className={column.ellipsis ? "ui-truncate" : undefined}
              style={{ textAlign: column.align }}>{cellValue(column, row, index)}</TableCell>)}
          </TableRow>{expandable && isOpen && <TableRow><TableCell colSpan={columns.length + 1}>{expandable.expandedRowRender(row)}</TableCell></TableRow>}</Fragment>;
        })}
      </TableBody>
    </TableSurface>
    {loading && !!rows.length && <LoadingPlaceholder label="Обновление таблицы" compact />}
    {reveal && !loading && (loadMoreFailed && rows.length === sorted.length
      ? <Button variant="outline" onClick={reveal}>Повторить загрузку строк</Button>
      : <ScrollBoundary key={`${rows.length}:${sorted.length}`} onReach={reveal} />)}
  </div>
  </Tooltip.Provider>;
}
