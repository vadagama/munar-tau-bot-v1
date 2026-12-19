// @vitest-environment jsdom
import { vi, test, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TaskDetails } from "./src/cards";
const { api } = vi.hoisted(() => ({api: vi.fn()}));
vi.mock("./src/api", () => ({api}));
test("выбор, просмотр и удаление вложений до отправки", () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = vi.fn();
  render(<TaskDetails card={{id:"task",number:"1",state:"in_progress",version:1,instruction:"Работа",can_execute:true,can_manage:false,can_approve:false}} lang="ru" run={vi.fn()} busy={false} />);
  fireEvent.click(screen.getByRole("button",{name:"Отправить отчёт"}));
  fireEvent.change(screen.getByLabelText("Прикрепить файлы",{selector:"input"}),{target:{files:[new File(["photo"],"photo.png",{type:"image/png"}),new File(["doc"],"act.pdf",{type:"application/pdf"})]}});
  fireEvent.click(screen.getByRole("button",{name:"Просмотреть: photo.png"}));
  expect(screen.getByRole("dialog").querySelector("img")?.alt).toBe("photo.png");
  fireEvent.click(screen.getByRole("button",{name:"Закрыть просмотр"}));
  fireEvent.click(screen.getByRole("button",{name:"Убрать: photo.png"}));
  expect(screen.queryByRole("button",{name:"Просмотреть: photo.png"})).toBeNull();
  expect(screen.getByRole("button",{name:"Просмотреть: act.pdf"})).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
});
