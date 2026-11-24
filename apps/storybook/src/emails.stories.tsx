import {
  changeEmailVerification,
  deleteAccountVerification,
  organizationInvitationEmail,
  passwordResetEmail,
  signInCodeEmail,
  signInLinkEmail,
  verifyEmail,
} from "@kipivo/email/templates";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect } from "storybook/test";
import { EmailPreview } from "./email-preview";

const meta = {
  title: "Emails/Authentication",
  component: EmailPreview,
  parameters: { layout: "padded" },
} satisfies Meta<typeof EmailPreview>;

export default meta;

function escapePattern(value: string) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}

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
    await expect(canvas.getByText(escapePattern(args.url))).toBeVisible();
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
    await expect(canvas.getByText(escapePattern(args.code))).toBeVisible();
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
    await expect(canvas.getByText(escapePattern(args.url))).toBeVisible();
  },
};

export const VerifyEmail: StoryObj<{ from: string; to: string; url: string }> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "alex@example.com",
    url: "https://kipivo.example/api/auth/verify-email?token=example-verify",
  },
  render: ({ from, to, url }) => <EmailPreview from={from} to={to} email={verifyEmail({ url })} />,
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Verify your Kipivo email email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.url));
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(canvas.getByText(escapePattern(args.url))).toBeVisible();
  },
};

export const ChangeEmail: StoryObj<{ from: string; to: string; newEmail: string; url: string }> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "alex@example.com",
    newEmail: "alex.new@example.com",
    url: "https://kipivo.example/api/auth/verify-email?token=example-change",
  },
  render: ({ from, to, newEmail, url }) => (
    <EmailPreview from={from} to={to} email={changeEmailVerification({ url, newEmail })} />
  ),
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Confirm your new Kipivo email email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.newEmail));
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(canvas.getByText(escapePattern(args.newEmail))).toBeVisible();
  },
};

export const DeleteAccount: StoryObj<{ from: string; to: string; url: string }> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "alex@example.com",
    url: "https://kipivo.example/api/auth/delete-user/callback?token=example-delete",
  },
  render: ({ from, to, url }) => (
    <EmailPreview from={from} to={to} email={deleteAccountVerification({ url })} />
  ),
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Confirm deleting your Kipivo account email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.url));
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(canvas.getByText(escapePattern(args.url))).toBeVisible();
  },
};

export const OrganizationInvitation: StoryObj<{
  from: string;
  to: string;
  organizationName: string;
  inviterName: string;
  role: string;
  url: string;
}> = {
  args: {
    from: "Kipivo <auth@kipivo.example>",
    to: "jamie@example.com",
    organizationName: "Acme Studio",
    inviterName: "Alex",
    role: "admin",
    url: "https://kipivo.example/invitations/inv-example-123",
  },
  render: ({ from, to, organizationName, inviterName, role, url }) => (
    <EmailPreview
      from={from}
      to={to}
      email={organizationInvitationEmail({ organizationName, inviterName, role, url })}
    />
  ),
  play: async ({ args, canvas, userEvent }) => {
    const frame = canvas.getByTitle("Join Acme Studio on Kipivo email preview");
    await expect(frame).toHaveAttribute("srcdoc", expect.stringContaining(args.url));
    await userEvent.click(canvas.getByRole("tab", { name: "Plain text" }));
    await expect(canvas.getByText(escapePattern(args.url))).toBeVisible();
  },
};
