import { MediaPicker } from "@munar/ui";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("открывает выбор файла на компьютере одной кнопкой", () => {
  vi.stubGlobal("Telegram", { WebApp: { platform: "tdesktop" } });
  const onPick = vi.fn();
  render(<MediaPicker kk={false} busy={false} onPick={onPick} />);
  const button = screen.getByRole("button", { name: "Прикрепить файлы" });
  const input = screen.getByLabelText<HTMLInputElement>("Прикрепить файлы", { selector: "input" });
  const click = vi.spyOn(input, "click");
  fireEvent.click(button);

  expect(click).toHaveBeenCalledOnce();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(input.multiple).toBe(true);
  expect(input.accept).toBe("");
  const file = new File(["document"], "readme.txt", { type: "text/plain" });
  fireEvent.change(input, { target: { files: [file] } });
  expect(onPick).toHaveBeenCalledWith([file]);
});

it.each(["android", "ios"])("разводит камеру и галерею в Telegram на %s", async platform => {
  vi.stubGlobal("Telegram", { WebApp: { platform } });
  const stop = vi.fn();
  const getUserMedia = vi.fn().mockResolvedValue({ getTracks: () => [{ stop }] });
  vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia } });
  const showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true; });
  const close = vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
    this.dispatchEvent(new Event("close"));
  });
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value: showModal },
    close: { configurable: true, value: close },
  });
  try {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    const onPick = vi.fn();
    render(<MediaPicker kk={false} busy={false} imageOnly onPick={onPick} />);
    fireEvent.click(screen.getByRole("button", { name: "Прикрепить файлы" }));
    expect(screen.queryByLabelText("Выбрать файлы")).toBeNull();
    const gallery = screen.getByLabelText<HTMLInputElement>("Выбрать из галереи");
    expect(gallery.accept).toBe("image/*");
    expect(gallery.multiple).toBe(false);
    expect(gallery).not.toHaveAttribute("capture");
    const photo = new File(["photo"], "existing.png", { type: "image/png" });
    fireEvent.change(gallery, { target: { files: [photo] } });
    expect(onPick).toHaveBeenCalledWith([photo]);
    expect(getUserMedia).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Прикрепить файлы" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Снять фото" })));
    expect(screen.getByRole("dialog", { name: "Камера" })).toBeInTheDocument();
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: { ideal: "environment" } } });

    const preview = screen.getByRole("dialog").querySelector("video")!;
    Object.defineProperties(preview, { videoWidth: { value: 640 }, videoHeight: { value: 480 } });
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => {
      callback(new Blob(["snapshot"], { type: "image/jpeg" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Снять фото" }));
    expect(drawImage).toHaveBeenCalledWith(preview, 0, 0);
    expect(onPick).toHaveBeenLastCalledWith([expect.objectContaining({ type: "image/jpeg" })]);
    expect(stop).toHaveBeenCalledOnce();
  } finally {
    Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
    Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
  }
});
