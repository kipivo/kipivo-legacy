import { passwordResetEmail, signInCodeEmail, signInLinkEmail } from "@kipivo/email/templates";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { EmailPreview } from "./email-preview";

const meta = {
  title: "Emails/Authentication",
  component: EmailPreview,
  parameters: { layout: "padded" },
} satisfies Meta<typeof EmailPreview>;

export default meta;

export const SignInLink: StoryObj<{ from: string; to: string; url: string }> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "alex@example.com",
    url: "https://kipivo.example/api/auth/magic-link/verify?token=example-token",
  },
  render: ({ from, to, url }) => (
    <EmailPreview from={from} to={to} email={signInLinkEmail({ url })} />
  ),
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Sign in to Kipivo email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.url));
    await userEvent.click(canvas.getByRole("button", { name: "Mobile" }));
    await expect(canvas.getByRole("button", { name: "Mobile" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(
      canvas.getByText(new RegExp(args.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))),
    ).toBeVisible();
  },
};

export const SignInCode: StoryObj<{ from: string; to: string; code: string }> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "alex@example.com",
    code: "482910",
  },
  render: ({ from, to, code }) => (
    <EmailPreview from={from} to={to} email={signInCodeEmail({ code })} />
  ),
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Your Kipivo sign-in code email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.code));
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(canvas.getByText(new RegExp(args.code))).toBeVisible();
  },
};

export const PasswordReset: StoryObj<{ from: string; to: string; url: string }> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "alex@example.com",
    url: "https://kipivo.example/reset-password#example-token",
  },
  render: ({ from, to, url }) => (
    <EmailPreview from={from} to={to} email={passwordResetEmail({ url })} />
  ),
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Reset your Kipivo password email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.url));
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(
      canvas.getByText(new RegExp(args.url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))),
    ).toBeVisible();
  },
};
