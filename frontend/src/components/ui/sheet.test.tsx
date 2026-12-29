import { render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { Sheet } from "./sheet";

/** The Content-Security-Policy blocks <style> tags, so the scroll lock must use a constructed stylesheet. */
it("locks background scrolling without injecting a style tag", () => {
  const css: string[] = [];
  vi.stubGlobal("CSSStyleSheet", class { replaceSync(t: string) { css.push(t); } });
  document.adoptedStyleSheets = [];
  const ui = (open: boolean) => <Sheet open={open} onOpenChange={() => {}} title="Source" subtitle="Chunk 1">text</Sheet>;
  const { rerender } = render(ui(true));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  expect(document.querySelectorAll("style")).toHaveLength(0);
  expect(document.adoptedStyleSheets).toHaveLength(1);
  expect(css[0]).toContain("overflow: hidden");
  rerender(ui(false));
  expect(document.adoptedStyleSheets).toHaveLength(0);
  vi.unstubAllGlobals();
});
