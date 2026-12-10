import { describe, expect, it } from "vitest";
import { parseGateApplicationInput } from "./gate-input.ts";

const input = {
  premises_id: "11111111-1111-4111-8111-111111111111",
  barrier_id: "22222222-2222-4222-8222-222222222222",
  plate_number: " 123 ABC 02 ",
  arrival_mode: "on_arrival",
};

describe("форма заявки на открытие шлагбаума", () => {
  it("принимает заявку по факту подъезда без ссылки", () => {
    expect(parseGateApplicationInput(input)).toEqual({
      ...input,
      plate_number: "123 ABC 02",
      expected_arrival_at: null,
      track_url: null,
    });
  });

  it("сохраняет обычную ссылку и нормализует время приезда", () => {
    const track = "http://maps.example/track?key=123#point";
    expect(parseGateApplicationInput({
      ...input,
      arrival_mode: "scheduled",
      expected_arrival_at: "2026-12-10T23:45:00+05:00",
      track_url: ` ${track} `,
    })).toMatchObject({
      expected_arrival_at: "2026-12-10T18:45:00.000Z",
      track_url: track,
    });
  });

  it.each([
    { premises_id: "" },
    { barrier_id: "barrier" },
    { plate_number: " " },
    { arrival_mode: "other" },
    { arrival_mode: "scheduled" },
    { arrival_mode: "scheduled", expected_arrival_at: "2026-12-10T23:45:00" },
    { arrival_mode: "scheduled", expected_arrival_at: "2027-02-29T23:45:00+05:00" },
    { expected_arrival_at: "2026-12-10T23:45:00+05:00" },
    { track_url: "javascript:alert(1)" },
    { track_url: "https:example.com" },
    { track_url: "https://example.com/a b" },
  ])("отклоняет некорректные поля %o", (change) => {
    expect(() => parseGateApplicationInput({ ...input, ...change }))
      .toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });
});
