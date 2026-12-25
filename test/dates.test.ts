import { expect, it } from "vitest";
import { fullDay, hijri } from "../web/src/format";

it("writes the day in full, with the year", () => {
  expect(fullDay(new Date(2026, 11, 25, 12))).toBe("Friday, 25 December 2026");
});

it("writes the Hijri date with its own month names", () => {
  expect(hijri(new Date(2026, 11, 25, 12))).toBe("16 Rajab 1448 AH");
  expect(hijri(new Date(2026, 1, 18, 12))).toBe("1 Ramadan 1447 AH");
  expect(hijri(new Date(2025, 2, 30, 12))).toBe("1 Shawwal 1446 AH");
});
