import { expect, test as base, type Page } from "@playwright/test";

export { expect };
export const RUNBOOK = "../data/sample_documents/payments_incident_runbook.txt";
export const PASSWORD = "reader-password-1";

/** Fails a test on any console error or crash. Requests a test makes fail on purpose are allowed by status. */
export const test = base.extend<{ allowed: number[]; watch: void }>({
  allowed: [[], { option: true }],
  watch: [async ({ page, allowed }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`crash: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !allowed.some((s) => m.text().includes(`status of ${s}`))) problems.push(m.text());
    });
    await use();
    expect(problems, "console errors").toEqual([]);
  }, { auto: true }],
});

export const isPhone = (page: Page) => page.viewportSize()!.width < 768;

export async function signUp(page: Page) {
  const email = `reader-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  await page.goto("/login");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel(/^Password/).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Research overview" })).toBeVisible();
  return email;
}

export async function open(page: Page, name: string) {
  if (isPhone(page)) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
}

export async function upload(page: Page, files: string[] = [RUNBOOK]) {
  await open(page, "Documents");
  await expect(page.getByText(/up to 1 MB/).first()).toBeVisible();
  await page.locator("input[type=file]").setInputFiles(files);
  await expect(page.locator("tbody").getByText("Indexed").first()).toBeVisible();
}

export async function ask(page: Page, question: string, wait = true) {
  await page.getByRole("textbox", { name: "Question" }).fill(question);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  if (wait) await expect(page.getByRole("button", { name: "Send", exact: true })).toBeVisible();
}

/** Nothing sticks out of the page sideways, and every visible control is inside the window or a scrolling area. */
export async function expectNothingClipped(page: Page) {
  // a drawer that is still sliding in is not clipped
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity));
  const clipped = await page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const scrolls = (el: Element | null): boolean => !!el && el !== document.body && (/(auto|scroll)/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth || scrolls(el.parentElement));
    return [document.documentElement.scrollWidth > width ? `page is ${document.documentElement.scrollWidth}px wide` : "",
      ...[...document.querySelectorAll("button, a, input:not([hidden]), select, textarea")].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && (r.left < -1 || r.right > width + 1) && !scrolls(el.parentElement);
      }).map((el) => el.outerHTML.slice(0, 120))].filter(Boolean);
  });
  expect(clipped).toEqual([]);
}
