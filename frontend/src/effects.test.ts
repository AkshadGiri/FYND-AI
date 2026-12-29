/** An effect's return value is its cleanup. `useEffect(() => call())` returns whatever call() returns, which
 *  crashes React when that is a Promise, so every effect must use a block body. */
const sources = import.meta.glob("./**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

it("no effect implicitly returns an expression or is async", () => {
  const bad = Object.entries(sources).filter(([f]) => !f.includes(".test."))
    .flatMap(([f, src]) => [...src.matchAll(/use(?:Layout)?Effect\(\s*(?!\(\)\s*=>\s*\{)[^\n]*/g)].map((m) => `${f}: ${m[0]}`));
  expect(bad).toEqual([]);
});
