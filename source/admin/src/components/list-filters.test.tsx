import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ListFilters, type FilterValues } from "./list-filters";
import { FilterDate } from "./filter-date";
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("мобильные фильтры применяются сразу, показывают ошибку периода и сбрасываются", () => {
  vi.spyOn(window, "matchMedia").mockImplementation(query => ({matches: query === "(max-width: 767px)", media: query, onchange:null,
    addListener:vi.fn(),removeListener:vi.fn(),addEventListener:vi.fn(),removeEventListener:vi.fn(),dispatchEvent:()=>false}));

  function Example() {
    const [values,setValues] = useState<FilterValues>({from:"",to:""});
    return <><output aria-label="Применённая дата">{values.from || "Нет"}</output>
      <ListFilters search={<input aria-label="Поиск" />} values={values} onChange={setValues}
        stateLabel="Состояние" stateOptions={[]} relatedLabel="Исполнитель" relatedOptions={[]} /></>;
 }
  render(<Example />);
  fireEvent.change(screen.getByLabelText("Период с"),{target:{value:"2026-10-25"}});
  expect(screen.getByLabelText("Применённая дата")).toHaveTextContent("2026-10-25");
  fireEvent.change(screen.getByLabelText("Период по"),{target:{value:"2026-10-24"}});
  expect(screen.getByRole("alert")).toHaveTextContent("Дата начала периода позже даты окончания");
  fireEvent.click(screen.getByRole("button",{name:"Сбросить фильтры"}));
  expect(screen.getByLabelText("Применённая дата")).toHaveTextContent("Нет");
  expect(screen.queryByRole("alert")).toBeNull();
});

it("календарь выбирает дату фильтра, закрывается и позволяет очистить выбор", () => {
  function Example() {
    const [value, setValue] = useState("2026-10-21");
    return <FilterDate label="Дата создания с" value={value} onChange={setValue} />;
  }
  render(<Example />);
  const trigger = screen.getByRole("button", { name: "Открыть календарь: Дата создания с" });
  const field = screen.getByRole("textbox", { name: "Дата создания с" });
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "Календарь: Дата создания с" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /22 октября 2026/ }));
  expect(field).toHaveValue("22.10.2026");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole("button", { name: "Очистить дату" }));
  expect(field).toHaveValue("");
});
