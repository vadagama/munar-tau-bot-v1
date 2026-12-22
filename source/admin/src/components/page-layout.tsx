import { Typography } from "../display-ui";
import { useCallback, useContext, useState, type ReactNode } from "react";
import { useMobile } from "../lib/use-mobile";

import "./page-layout.css";
import { CabinetSectionContext, SectionIcon } from "./cabinet-appearance/section-icon";
import { FilterSortSummary, PageControlsContext } from "./page-controls";
import { TableSettingsContext } from "./table-settings-context";

/** Общая иерархия кабинета: заголовок → действия → фильтры → содержимое. */
export function PageLayout({ title, extra, actions, filters, tableActions, children }: {
  title: ReactNode;
  extra?: ReactNode;
  actions?: ReactNode;
  filters?: ReactNode;
  tableActions?: ReactNode;
  children: ReactNode;
}) {
  const mobile = useMobile();
  const section = useContext(CabinetSectionContext);
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [searchTarget, setSearchTarget] = useState<HTMLDivElement | null>(null);
  const [sortTarget, setSortTarget] = useState<HTMLDivElement | null>(null);
  const [sortIds, setSortIds] = useState<string[]>([]);
  const registerSort = useCallback((id: string) => {
    setSortIds(ids => [...ids, id]);
    return () => setSortIds(ids => ids.filter(value => value !== id));
  }, []);
  const [tableCount, setTableCount] = useState(0);
  const register = useCallback(() => {
    setTableCount(count => count + 1);
    return () => setTableCount(count => count - 1);
  }, []);
  return (
    <TableSettingsContext.Provider value={{ target, register }}>
    <PageControlsContext.Provider value={{ searchTarget, sortTarget, sortOwner: sortIds[0], registerSort }}>
      <section className="cabinet-page">
        <header className="cabinet-page__header">
          <Typography.Title level={2} className="cabinet-page__title">{section ? <span className="cabinet-section-title"><SectionIcon section={section} />{title}</span> : title}</Typography.Title>
          {extra && <div className="cabinet-page__view">{extra}</div>}
        </header>
        {mobile ? <>
          <div className="cabinet-page__toolbar">
            <div className="cabinet-page__search" ref={setSearchTarget} />
            {(actions || tableActions) && <div className="cabinet-page__actions" role="group" aria-label="Действия страницы">{actions}{tableActions}</div>}
          </div>
          <details className="cabinet-page__compact-filters" hidden={!filters && sortIds.length === 0}>
            <FilterSortSummary />
            <div className="cabinet-page__filters" role="search" aria-label="Фильтры страницы">
              {filters && <div className="cabinet-page__filter-fields">{filters}</div>}
              <div className="cabinet-page__sort" ref={setSortTarget} />
            </div>
          </details>
        </> : <>
          {actions && <div className="cabinet-page__actions" role="group" aria-label="Действия страницы">{actions}</div>}
          {(filters || tableActions || tableCount > 0) && <div className="cabinet-page__filters"
            role={filters ? "search" : undefined} aria-label={filters ? "Фильтры страницы" : undefined}>
            {filters && <div className="cabinet-page__filter-fields">{filters}</div>}
            <div className="cabinet-page__table-settings" ref={setTarget}>
              {tableActions}
            </div>
          </div>}
        </>}
        <div className="cabinet-page__workspace">{children}</div>
      </section>
    </PageControlsContext.Provider>
    </TableSettingsContext.Provider>
  );
}
