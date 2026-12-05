import { Fragment, useState, type CSSProperties, type HTMLAttributes, type Key, type ReactNode } from "react";
import { Button, Table as TableSurface, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@munar/ui";

export type SortOrder = "ascend" | "descend" | null;
export interface ColumnType<T> {
  key?: Key;
  title?: ReactNode;
  dataIndex?: string | number | readonly (string | number)[];
  width?: CSSProperties["width"];
  align?: CSSProperties["textAlign"];
  ellipsis?: boolean;
  // Columns can select different value types, including nested and computed fields.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render?: (value: any, record: T, index: number) => ReactNode;
  sorter?: (a: T, b: T, order?: SortOrder) => number;
  sortOrder?: SortOrder;
}
export type ColumnsType<T> = ColumnType<T>[];
export type TableColumnsType<T> = ColumnsType<T>;
interface Pagination {
  current?: number;
  pageSize?: number;
  defaultPageSize?: number;
  total?: number;
  showSizeChanger?: boolean;
  onChange?: (page: number, pageSize: number) => void;
}
export interface TableProps<T> {
  columns?: ColumnType<T>[];
  dataSource?: readonly T[];
  rowKey?: string | ((row: T, index: number) => Key);
  onRow?: (row: T, index: number) => HTMLAttributes<HTMLTableRowElement>;
  pagination?: Pagination | false;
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

function pageButtons(current: number, total: number) {
  return [...new Set([1, current - 1, current, current + 1, total])].filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
}

export function Table<T extends object>({ columns = [], dataSource = [], rowKey = "key", onRow, pagination = {}, expandable,
  locale, loading, showHeader = true, className, size, tableLayout, scroll }: TableProps<T>) {
  const [localPage, setPage] = useState(1);
  const [localSize, setSize] = useState<number>();
  const [sort, setSort] = useState<{ key?: Key; order: SortOrder }>({ order: null });
  const [expanded, setExpanded] = useState<Key[]>([]);
  const columnKey = (column: ColumnType<T>, index: number) => column.key ?? String(column.dataIndex ?? index);
  const sortedColumn = columns.find((column, i) => column.sortOrder || (sort.order && columnKey(column, i) === sort.key));
  const order = sortedColumn?.sortOrder ?? sort.order;
  const sorted = sortedColumn?.sorter && order
    ? [...dataSource].sort((a, b) => sortedColumn.sorter!(a, b, order) * (order === "ascend" ? 1 : -1))
    : dataSource;
  const pageSize = localSize ?? (pagination ? pagination.pageSize ?? pagination.defaultPageSize : undefined) ?? 10;
  const total = pagination ? pagination.total ?? sorted.length : sorted.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, pagination && pagination.current || localPage);
  const serverPage = pagination && pagination.total !== undefined && pagination.total > sorted.length;
  const rows = !pagination || serverPage ? sorted : sorted.slice((page - 1) * pageSize, page * pageSize);
  function changePage(next: number, nextSize = pageSize) {
    setPage(next);
    if (pagination) pagination.onChange?.(next, nextSize);
  }
  function sortBy(column: ColumnType<T>, index: number) {
    if (!column.sorter) return;
    const key = columnKey(column, index);
    const next = key !== sort.key || !order ? "ascend" : order === "ascend" ? "descend" : null;
    setSort({key, order: next});
    if (page !== 1) changePage(1);
  }
  return <div aria-busy={loading || undefined} className={className}>
    {loading && <div className="ui-table-status" role="status">Загрузка…</div>}
    <TableSurface className="ui-data-table" data-density={size} style={{ minWidth: scroll?.x, tableLayout }}>
      {showHeader && <TableHeader><TableRow>{expandable && <TableHead aria-label="Подробности" />}
        {columns.map((column, i) => <TableHead key={columnKey(column, i)} style={{ width: column.width, textAlign: column.align }}
          aria-sort={column === sortedColumn && order ? (order === "ascend" ? "ascending" : "descending") : undefined}
          onClick={column.sorter ? () => sortBy(column, i) : undefined}>
          {column.sorter ? <button type="button" className="ui-sort">{column.title}
            <span aria-hidden>{column === sortedColumn && order ? (order === "ascend" ? "↑" : "↓") : "↕"}</span>
          </button> : column.title}
        </TableHead>)}
      </TableRow></TableHeader>}
      <TableBody>
        {!rows.length && !loading && <TableRow><TableCell colSpan={columns.length + Number(!!expandable)} className="ui-empty-cell">{locale?.emptyText ?? "Нет данных"}</TableCell></TableRow>}
        {rows.map((row, index) => {
          const key = typeof rowKey === "function" ? rowKey(row, index) : (row as Record<string, Key>)[rowKey] ?? index;
          const isOpen = expanded.includes(key);
          return <Fragment key={key}><TableRow {...onRow?.(row, index)}>{expandable && <TableCell><Button variant="outline" size="icon-sm"
            aria-label={isOpen ? "Свернуть запись" : "Развернуть запись"} aria-expanded={isOpen}
            onClick={() => setExpanded(keys => keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key])}>{isOpen ? "−" : "+"}</Button></TableCell>}
            {columns.map((column, i) => <TableCell key={columnKey(column, i)} className={column.ellipsis ? "ui-truncate" : undefined}
              style={{ textAlign: column.align }}>{cellValue(column, row, index)}</TableCell>)}
          </TableRow>{expandable && isOpen && <TableRow><TableCell colSpan={columns.length + 1}>{expandable.expandedRowRender(row)}</TableCell></TableRow>}</Fragment>;
        })}
      </TableBody>
    </TableSurface>
    {pagination && (pages > 1 || pagination.showSizeChanger) && <nav aria-label="Страницы таблицы" className="ui-pagination">
      <Button size="sm" variant="ghost" disabled={page === 1} aria-label="Предыдущая страница" onClick={() => changePage(page - 1)}>‹</Button>
      {pageButtons(page, pages).map((p, i, numbers) => <Fragment key={p}>{i > 0 && p > numbers[i - 1]! + 1 && <span>…</span>}
        <Button size="sm" variant={p === page ? "secondary" : "ghost"} aria-current={p === page ? "page" : undefined} onClick={() => changePage(p)}>{p}</Button></Fragment>)}
      <Button size="sm" variant="ghost" disabled={page === pages} aria-label="Следующая страница" onClick={() => changePage(page + 1)}>›</Button>
      {pagination.showSizeChanger && <select aria-label="Строк на странице" value={pageSize} onChange={e => {
        const next = Number(e.target.value); setSize(next); changePage(1, next);
      }}>{[...new Set([10,20,50,100,pageSize])].sort((a,b)=>a-b).map(n => <option key={n} value={n}>{n} на странице</option>)}</select>}
    </nav>}
  </div>;
}
