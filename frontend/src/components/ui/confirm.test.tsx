import { act, fireEvent, render, screen } from "@testing-library/react";
import { confirm, ConfirmHost } from "./confirm";

const q = { title: "Delete guide.md?", body: "It can't be recovered.", action: "Delete document" };

it.each([["Delete document", true], ["Cancel", false]])("%s answers %s", async (name, answer) => {
  render(<ConfirmHost />);
  let result: boolean | undefined;
  await act(async () => { void confirm(q).then((r) => { result = r; }); });
  expect(screen.getByRole("alertdialog", { name: q.title })).toHaveAccessibleDescription(q.body);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name })); });
  expect(result).toBe(answer);
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("Escape means no", async () => {
  render(<ConfirmHost />);
  let result: boolean | undefined;
  await act(async () => { void confirm(q).then((r) => { result = r; }); });
  await act(async () => { fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" }); });
  expect(result).toBe(false);
});
