import AxeBuilder from "@axe-core/playwright";
import { ask, expect, expectNothingClipped, isPhone, open, PASSWORD, RUNBOOK, signUp, test, upload } from "./fixtures";

test.describe("signing in", () => {
  test.use({ allowed: [401] });
  test("a wrong password is refused, the right one opens the page that was asked for", async ({ page }) => {
    const email = await signUp(page);
    if (isPhone(page)) await page.getByRole("button", { name: "Open menu" }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.goto("/documents");
    await expect(page).toHaveURL("/login");
    await expect(page).toHaveTitle("Sign in · FYND RAG");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL("/documents");
  });
});

test.describe("uploading", () => {
  test.use({ allowed: [400, 409] });
  test("every file gets its own result", async ({ page }) => {
    await signUp(page);
    await upload(page);
    await page.locator("input[type=file]").setInputFiles([RUNBOOK, "package.json"]);
    const results = page.getByRole("list", { name: "Upload results" }).getByRole("listitem");
    await expect(results.nth(0)).toContainText("Duplicate");
    await expect(results.nth(1)).toContainText("Rejected");
    await expectNothingClipped(page);
  });
});

test("ask, follow up, open the source, refresh", async ({ page }) => {
  await signUp(page);
  await upload(page);
  await open(page, "Research Chat");
  await ask(page, "What does error PAY-4012 mean?");
  await expect(page).toHaveURL(/\/chat\/[\w-]{36}$/);
  await expect(page.locator("strong", { hasText: "currency mismatch" })).toBeVisible();
  await expect(page.getByText("Citations match sources")).toBeVisible();
  await expectNothingClipped(page);

  await ask(page, "Is it retryable?");
  await page.getByRole("button", { name: "Inspect" }).last().click();
  await expect(page.getByText("Is error PAY-4012 retryable?")).toBeVisible();
  await page.keyboard.press("Escape");

  // beside the answer on wide screens, over it on phones
  await page.locator("button[data-cite]").first().click();
  const evidence = page.getByRole(isPhone(page) ? "dialog" : "complementary", { name: isPhone(page) ? /payments_incident/ : "Evidence" });
  await expect(evidence.getByRole("blockquote")).toContainText("PAY-4012");
  await expect(evidence.getByText("Document context")).toBeVisible();
  await expectNothingClipped(page);
  await page.keyboard.press("Escape");
  await expect(evidence).toBeHidden();

  await page.reload();
  await expect(page.getByText("Is it retryable?")).toBeVisible();
  await expect(page.getByText("Citations match sources")).toHaveCount(2);
});

test("stop keeps the partial answer and offers a retry", async ({ page }) => {
  await signUp(page);
  await upload(page);
  await open(page, "Research Chat");
  await ask(page, "Explain error PAY-4012 slowly", false);
  await expect(page.getByText(/card issuer/).first()).toBeVisible();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("Stopped", { exact: true })).toBeVisible();
  await expect(page.getByText(/citations were not validated/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeEnabled();
});

test("a new conversation started mid-reply stays empty", async ({ page }) => {
  await signUp(page);
  await upload(page);
  await open(page, "Research Chat");
  await ask(page, "Explain error PAY-4012 slowly", false);
  await expect(page.getByText(/card issuer/).first()).toBeVisible();
  if (page.viewportSize()!.width < 1024) await page.getByRole("button", { name: "Conversations" }).click();
  await page.getByRole("button", { name: "New conversation" }).click();
  await expect(page).toHaveURL("/chat");
  await expect(page.getByRole("heading", { name: "Discover what your documents know." })).toBeVisible();
  await page.waitForTimeout(500); // late words from the old answer would arrive now
  await expect(page.getByText(/card issuer/)).toHaveCount(0);
  await ask(page, "What does error PAY-4012 mean?");
  await expect(page.getByText("Citations match sources")).toHaveCount(1);
});

test("search can be limited to one document", async ({ page }) => {
  await signUp(page);
  await upload(page, [RUNBOOK, "../data/sample_documents/http_caching_handbook.md"]);
  await expect(page.locator("tbody").getByText("Indexed")).toHaveCount(2);
  await open(page, "Research Chat");
  await page.getByRole("button", { name: /^Search in/ }).click();
  await page.getByRole("checkbox", { name: "http_caching_handbook.md" }).check();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Search in: http_caching_handbook.md" })).toBeVisible();
  await ask(page, "What does the no-cache directive do?");
  await expect(page.locator("main").getByText("http_caching_handbook.md", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("payments_incident_runbook.txt")).toHaveCount(0);
});

test("pages are accessible and nothing is clipped", async ({ page }) => {
  test.slow();
  const check = async (name: string) => {
    await expectNothingClipped(page);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
    expect.soft(violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => n.html.slice(0, 140)).join(" | ")}`)).toEqual([]);
  };
  await page.goto("/login");
  await check("login");
  await page.getByLabel("Email").fill("admin@fynd.test");
  await page.getByLabel("Password").fill("admin-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Research overview" })).toBeVisible();
  for (const [path, title, tab = title] of [["/", "Research overview", "Overview"], ["/inspector", "Retrieval Inspector"], ["/documents", "Documents"], ["/settings", "Account"], ["/evaluation", "Evaluation"], ["/admin", "Admin"]]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`${tab} · FYND RAG`);
    await page.waitForLoadState("networkidle");
    await check(path);
  }
  await page.goto("/chat");
  await page.waitForLoadState("networkidle");
  await check("/chat");
});

test("inspect a query, compare the stages, then delete the document", async ({ page }) => {
  await signUp(page);
  await upload(page);
  await open(page, "Retrieval Inspector");
  await page.getByLabel("Query").fill("PAY-4012");
  await page.getByRole("button", { name: "Inspect", exact: true }).click();
  const row = page.getByRole("region", { name: /Rank of each passage/ }).getByRole("row", { name: /payments_incident_runbook/ });
  await expect(row.getByText("#1")).toHaveCount(4); // the only document leads in every stage
  await row.getByRole("button").click();
  await expect(page.getByRole("blockquote")).toContainText("PAY-4012");
  await expectNothingClipped(page);

  await open(page, "Documents");
  await page.getByRole("button", { name: /^Delete payments_incident/ }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("tbody").getByText("Indexed")).toHaveCount(1);
  await page.getByRole("button", { name: /^Delete payments_incident/ }).click();
  await page.getByRole("button", { name: "Delete document" }).click();
  await expect(page.getByText("No documents yet")).toBeVisible();
});

test("the overview fills with real activity, and the sidebar stays collapsed", async ({ page }) => {
  await signUp(page);
  await expect(page.getByRole("heading", { name: "Your research workspace starts here." })).toBeVisible();
  await expectNothingClipped(page);
  await upload(page);
  await open(page, "Research Chat");
  await ask(page, "What does error PAY-4012 mean?");
  await open(page, "Overview");
  await expect(page.getByRole("button", { name: /: 1 conversation, 1 document$/ })).toHaveCount(1);
  await expect(page.getByText("1 answer so far", { exact: false })).toBeVisible();
  await expectNothingClipped(page);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(violations.map((v) => `${v.id} ${v.nodes.map((n) => n.html.slice(0, 140)).join(" | ")}`)).toEqual([]);
  if (isPhone(page)) return;
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page).toHaveURL("/documents");
});

test("everything still fits at 360 px", async ({ page }, info) => {
  test.skip(info.project.name !== "chromium-390", "one small-screen run is enough");
  await page.setViewportSize({ width: 360, height: 740 });
  await signUp(page);
  await upload(page);
  await expectNothingClipped(page);
  await open(page, "Research Chat");
  await ask(page, "What does error PAY-4012 mean?");
  await expect(page.getByRole("combobox", { name: "Retrieval mode" })).toBeVisible();
  await expectNothingClipped(page);
  await page.getByRole("button", { name: "Conversations" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: /^Delete/ })).toBeVisible();
  await expectNothingClipped(page);
});
