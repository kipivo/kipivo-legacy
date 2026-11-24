import { DashboardIcon, SettingsIcon, TerminalIcon } from "@kipivo/ui/icons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@kipivo/ui/components/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@kipivo/ui/components/sidebar";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, screen, waitFor } from "storybook/test";
import { docsFor } from "./documentation";

const items = [
  { label: "Workbench", href: "#workbench", icon: DashboardIcon },
  { label: "Local runs", href: "#runs", icon: TerminalIcon },
];

function Example() {
  const [current, setCurrent] = useState("#workbench");
  return (
    <Sidebar className="h-64">
      <SidebarHeader>
        <span className="px-3 text-sm font-semibold">Kipivo</span>
      </SidebarHeader>
      <SidebarContent aria-label="Workspace">
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarMenu>
            {items.map(({ label, href, icon: Icon }) => (
              <SidebarMenuItem key={href}>
                <SidebarMenuButton
                  render={
                    <a
                      href={href}
                      onClick={(event) => {
                        event.preventDefault();
                        setCurrent(href);
                      }}
                    />
                  }
                  isActive={current === href}
                  aria-current={current === href ? "page" : undefined}
                >
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton />}>
                <SettingsIcon aria-hidden="true" />
                <span>Account</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top">
                <DropdownMenuGroup>
                  <DropdownMenuItem>Sign out</DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

const meta = {
  title: "Components/Sidebar Menu",
  component: SidebarMenu,
  tags: ["autodocs"],
  parameters: docsFor("sidebarMenu"),
  render: () => <Example />,
} satisfies Meta<typeof SidebarMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvas, userEvent }) => {
    const workbench = canvas.getByRole("link", { name: "Workbench" });
    const runs = canvas.getByRole("link", { name: "Local runs" });
    await expect(workbench).toHaveAttribute("aria-current", "page");
    workbench.focus();
    await userEvent.tab();
    await expect(runs).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(runs).toHaveAttribute("aria-current", "page");
    await expect(runs).toHaveAttribute("data-active");
    await expect(workbench).not.toHaveAttribute("data-active");
    const account = canvas.getByRole("button", { name: "Account" });
    await userEvent.tab();
    await expect(account).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect(await screen.findByRole("menuitem", { name: "Sign out" })).toBeInTheDocument();
    await expect(account).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(account).toHaveFocus());
  },
};
