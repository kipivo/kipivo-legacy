import { ShortcutGroup } from "@kipivo/ui/blocks/shortcut-group";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = {
  title: "Patterns/Keyboard shortcuts",
  component: ShortcutGroup,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component: "Group shortcuts by where they work. Key labels adapt to the current platform.",
      },
    },
  },
  decorators: [
    (Story) => (
      <div className="max-w-sm text-sm">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShortcutGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Settings: Story = {
  args: {
    title: "Personal settings",
    shortcuts: [
      { label: "Search settings", shortcut: "Mod+F" },
      { label: "Clear search", shortcut: "Escape" },
      { label: "Close settings", shortcut: "Mod+W" },
    ],
  },
};
