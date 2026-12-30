import { dailyActivity } from "./activity";

it("counts per local day, keeps empty days and ignores anything older", () => {
  const now = new Date(2026, 2, 2, 9); // crosses a month boundary
  const at = (y: number, m: number, d: number, h = 23) => ({ created_at: new Date(y, m, d, h, 59).toISOString() });
  const days = dailyActivity([at(2026, 2, 2, 0), at(2026, 1, 28), at(2026, 1, 28), at(2026, 1, 1)], [at(2026, 2, 1)], 4, now);
  expect(days.map((d) => d.date.getDate())).toEqual([27, 28, 1, 2]);
  expect(days.map((d) => d.conversations)).toEqual([0, 2, 0, 1]);
  expect(days.map((d) => d.documents)).toEqual([0, 0, 1, 0]);
});
