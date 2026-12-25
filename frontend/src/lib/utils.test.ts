import { fmt, fmtMs, STRATEGY_COLOR, STRATEGY_LABEL } from "./utils";

it("never renders a missing metric as a number", () => {
  expect(fmt(null)).toBe("—");
  expect(fmt(undefined)).toBe("—");
  expect(fmt(0)).toBe("0.000");
  expect(fmtMs(1500)).toBe("1.50 s");
});

it("every strategy has a fixed label and color", () => {
  for (const s of ["vector", "bm25", "hybrid", "hybrid_rerank"]) { expect(STRATEGY_LABEL[s]).toBeTruthy(); expect(STRATEGY_COLOR[s]).toMatch(/series-\d/); }
});
