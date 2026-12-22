import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Field } from "./ui";

describe("Field", () => {
  it("links the hint to the control as its description, not its name", () => {
    render(
      <Field label="PDF version" hint="Opens everywhere.">
        <select>
          <option>PDF 1.7</option>
        </select>
      </Field>,
    );
    const select = screen.getByRole("combobox", { name: /^PDF version/ });
    expect(select).toHaveAccessibleDescription("Opens everywhere.");
    expect(select).not.toHaveAccessibleName(/Opens everywhere/);
  });

  it("leaves a control without hint undescribed", () => {
    render(
      <Field label="Name">
        <input />
      </Field>,
    );
    expect(screen.getByRole("textbox", { name: "Name" })).not.toHaveAttribute("aria-describedby");
  });
});
