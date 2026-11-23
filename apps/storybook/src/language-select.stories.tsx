import { LanguageSelect } from "@kipivo/ui/components/language-select";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, screen, userEvent, within } from "storybook/test";

const meta = {
  title: "Components/Language Select",
  component: LanguageSelect,
  tags: ["autodocs"],
  args: { locale: "en", onSelect: fn() },
} satisfies Meta<typeof LanguageSelect>;
export default meta;
type Story = StoryObj<typeof meta>;

export const ExplicitOnly: Story = {
  render: function LanguageExample({ locale: initialLocale, onSelect }) {
    const [locale, setLocale] = useState(initialLocale);
    return (
      <LanguageSelect
        locale={locale}
        onSelect={(next) => {
          setLocale(next);
          onSelect(next);
        }}
      />
    );
  },
  parameters: { controls: { disable: true } },
  play: async ({ canvas }) => {
    const trigger = canvas.getByRole("combobox", { name: "Language" });
    await userEvent.click(trigger);
    // The popup renders in a portal; the test runner gives it no layout box, so
    // assert presence instead of visibility.
    const listbox = within(await screen.findByRole("listbox"));
    await expect(listbox.getAllByRole("option")).toHaveLength(2);
    await expect(
      listbox.getByRole("option", { name: "English", selected: true }),
    ).toBeInTheDocument();
    await userEvent.click(listbox.getByRole("option", { name: "简体中文" }));
    await expect(canvas.getByRole("combobox", { name: "语言" })).toHaveTextContent("简体中文");
  },
};
