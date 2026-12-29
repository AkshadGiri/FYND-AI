import config from "../vercel.json";

const headers = Object.fromEntries(config.headers[0].headers.map((h) => [h.key, h.value]));
const csp = Object.fromEntries((headers["Content-Security-Policy"] ?? "").split(";").map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

it("allows only the site itself and the API origin", () => {
  expect(config.headers[0].source).toBe("/(.*)");
  expect(csp["default-src"]).toEqual(["'self'"]);
  expect(csp["script-src"]).toEqual(["'self'"]);
  expect(csp["connect-src"]).toEqual(["'self'", "https://fynd-rag-api.onrender.com"]);
  expect(csp["object-src"]).toEqual(["'none'"]);
  expect(csp["base-uri"]).toEqual(["'none'"]);
  expect(csp["frame-ancestors"]).toEqual(["'none'"]);
  expect(csp["form-action"]).toEqual(["'self'"]);
});
