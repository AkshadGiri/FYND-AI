import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "./ErrorBoundary";

const Bad = (): never => { throw new Error("boom"); };

it("replaces a crashed page with a reload button and recovers on navigation", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const view = render(<ErrorBoundary resetKey="/a"><Bad /></ErrorBoundary>);
  expect(screen.getByRole("alert")).toHaveTextContent(/Something went wrong/);
  expect(screen.getByRole("button", { name: "Reload page" })).toBeInTheDocument();
  view.rerender(<ErrorBoundary resetKey="/b"><p>fine</p></ErrorBoundary>);
  expect(screen.getByText("fine")).toBeInTheDocument();
  log.mockRestore();
});
