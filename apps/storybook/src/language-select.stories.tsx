import { LanguageSelect, type LanguagePreference } from "@kipivo/ui/components/language-select";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, within } from "storybook/test";

const meta = {
  title: "Components/Language Select",
  component: LanguageSelect,
  tags: ["autodocs"],
  args: { value: "en", locale: "en", onSelect: fn() },
} satisfies Meta<typeof LanguageSelect>;
export default meta;
type Story = StoryObj<typeof meta>;

function LanguageExample({ allowAuto }: { allowAuto?: boolean }) {
  const [value, setValue] = useState<LanguagePreference>("en");
  const locale = value === "auto" ? "en" : value;
  return <LanguageSelect value={value} locale={locale} allowAuto={allowAuto} onSelect={setValue} />;
}

export const WithAutomatic: Story = {
  render: () => <LanguageExample />,
  parameters: { controls: { disable: true } },
  play: async ({ canvas }) => {
    const trigger = canvas.getByRole("combobox", { name: "Language" });
    await userEvent.click(trigger);
    // The popup renders in a portal; the test runner gives it no layout box, so
    // assert presence instead of visibility.
    const listbox = within(await screen.findByRole("listbox"));
    await expect(listbox.getByRole("option", { name: "Use browser language" })).toBeInTheDocument();
    await expect(listbox.getByRole("option", { name: "English" })).toBeInTheDocument();
    await expect(listbox.getByRole("option", { name: "简体中文" })).toBeInTheDocument();
    await expect(canvas.getByRole("combobox", { name: "Language" })).toHaveTextContent("English");
  },
};

export const ExplicitOnly: Story = {
  render: () => <LanguageExample allowAuto={false} />,
  parameters: { controls: { disable: true } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Language" }));
    const listbox = within(await screen.findByRole("listbox"));
    await expect(listbox.queryAllByRole("option", { name: "Use browser language" })).toHaveLength(
      0,
    );
    await expect(listbox.getByRole("option", { name: "English" })).toBeInTheDocument();
  },
};
