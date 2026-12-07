import { Fragment, isValidElement, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { LoadingPlaceholder } from "@munar/ui";
import { Empty } from "./status";

interface ListProps<T> {
  dataSource?: readonly T[];
  renderItem: (row: T, index: number) => ReactNode;
  header?: ReactNode;
  loading?: boolean;
  locale?: { emptyText?: ReactNode };
  size?: "small";
  "aria-label"?: string;
}

export function List<T>({ dataSource = [], renderItem, header, loading, locale, size, "aria-label": label }: ListProps<T>) {
  return <div data-ui="list" data-density={size} aria-busy={loading || undefined}>
    {header && <div className="cabinet-list-header">{header}</div>}
    {loading && <LoadingPlaceholder compact={dataSource.length > 0} />}
    {dataSource.length > 0 ? <ul aria-label={label} className="cabinet-list">
      {dataSource.map((row, index) => {
        const content = renderItem(row, index);
        return <Fragment key={isValidElement(content) && content.key != null ? content.key : index}>{content}</Fragment>;
      })}
    </ul> : !loading && <Empty description={locale?.emptyText} />}
  </div>;
}

function Item({ actions, children, ...props }: ComponentPropsWithoutRef<"li"> & { actions?: ReactNode[] }) {
  return <li data-ui="list-item" {...props}>
    {children}
    {actions?.length ? <div className="cabinet-list-actions">{actions}</div> : null}
  </li>;
}
function Meta({ title, description }: { title?: ReactNode; description?: ReactNode }) {
  return <div className="cabinet-list-meta">
    {title != null && <h4>{title}</h4>}
    {description != null && <div>{description}</div>}
  </div>;
}
Item.Meta = Meta;
List.Item = Item;
