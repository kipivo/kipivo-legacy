export interface EmailContent {
  subject: string;
  text: string;
  html: string;
}

const escapeMap: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => escapeMap[char] ?? char);
}

function safeHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    // Fall through to null for malformed URLs.
  }
  return null;
}

interface LayoutOptions {
  preheader: string;
  heading: string;
  intro: string;
  bodyHtml: string;
  footnote: string;
}

function renderEmailLayout({ preheader, heading, intro, bodyHtml, footnote }: LayoutOptions) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#FAF9F5;color:#242722;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">
      ${escapeHtml(preheader)}
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAF9F5;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E6E2DA;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px 0 32px;">
                <table role="presentation" cellpadding="0" cellspacing="0" border="0">
                  <tr>
                    <td style="width:24px;height:24px;border-radius:6px;background-color:#151516;text-align:center;vertical-align:middle;font-size:13px;font-weight:700;color:#FF6B4A;line-height:24px;">
                      K<span style="color:#FFB02E;">.</span>
                    </td>
                    <td style="padding-left:10px;font-size:15px;font-weight:600;letter-spacing:-0.01em;color:#242722;">
                      Kipivo
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 0 32px;">
                <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:650;letter-spacing:-0.02em;color:#242722;">
                  ${escapeHtml(heading)}
                </h1>
                <p style="margin:0;font-size:15px;line-height:1.6;color:#4B4F49;">
                  ${escapeHtml(intro)}
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 0 32px;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:24px 32px 28px 32px;">
                <p style="margin:0;padding-top:20px;border-top:1px solid #ECE8E0;font-size:13px;line-height:1.55;color:#6E726B;">
                  ${escapeHtml(footnote)}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function renderActionLink(
  label: string,
  url: string,
  variant: "default" | "destructive" = "default",
) {
  const safeUrl = safeHttpUrl(url);
  const escapedUrl = escapeHtml(url);
  const background = variant === "destructive" ? "#B42318" : "#343A36";
  const button = safeUrl
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
        <tr>
          <td style="border-radius:8px;background-color:${background};">
            <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:600;line-height:1;color:#FAF9F5;text-decoration:none;border-radius:8px;">
              ${escapeHtml(label)}
            </a>
          </td>
        </tr>
      </table>`
    : "";
  return `${button}
    <p style="margin:0 0 8px 0;font-size:12px;line-height:1.5;color:#6E726B;">
      Or copy and paste this link into your browser:
    </p>
    <p style="margin:0;padding:12px 14px;background-color:#F5F3EE;border:1px solid #E6E2DA;border-radius:8px;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:12px;line-height:1.5;color:#242722;word-break:break-all;">
      ${escapedUrl}
    </p>`;
}

export function signInLinkEmail({ url }: { url: string }): EmailContent {
  return {
    subject: "Sign in to Kipivo",
    text: `Open this link to sign in within 5 minutes:\n${url}\nIf you didn't request it, ignore this email.`,
    html: renderEmailLayout({
      preheader: "Your one-time sign-in link expires in 5 minutes.",
      heading: "Sign in to Kipivo",
      intro: "Open the link below to sign in to your account. This link expires in 5 minutes.",
      bodyHtml: renderActionLink("Sign in to Kipivo", url),
      footnote: "If you didn't request this sign-in link, you can safely ignore this email.",
    }),
  };
}

export function signInCodeEmail({ code }: { code: string }): EmailContent {
  return {
    subject: "Your Kipivo sign-in code",
    text: `Your sign-in code is ${code}. It expires in 5 minutes. Do not share it.`,
    html: renderEmailLayout({
      preheader: `Your Kipivo sign-in code is ${code}.`,
      heading: "Your sign-in code",
      intro: "Enter this one-time code to sign in to Kipivo. It expires in 5 minutes.",
      bodyHtml: `<div style="padding:18px 20px;background-color:#151516;border-radius:10px;text-align:center;">
        <span style="font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:28px;font-weight:700;letter-spacing:0.28em;color:#FFFAF4;">
          ${escapeHtml(code)}
        </span>
      </div>`,
      footnote: "Do not share this code with anyone. If you didn't request it, ignore this email.",
    }),
  };
}

export function passwordResetEmail({ url }: { url: string }): EmailContent {
  return {
    subject: "Reset your Kipivo password",
    text: `Choose a new password using this link:\n${url}\nIf you didn't request this, ignore this email.`,
    html: renderEmailLayout({
      preheader: "Reset your Kipivo account password.",
      heading: "Reset your password",
      intro:
        "Use the link below to choose a new password. Existing sessions will be signed out once you save it.",
      bodyHtml: renderActionLink("Reset password", url),
      footnote: "If you didn't request a password reset, you can safely ignore this email.",
    }),
  };
}

export function verifyEmail({ url }: { url: string }): EmailContent {
  return {
    subject: "Verify your Kipivo email",
    text: `Verify your email address using this link:\n${url}\nIf you didn't create a Kipivo account, ignore this email.`,
    html: renderEmailLayout({
      preheader: "Confirm your email address for Kipivo.",
      heading: "Verify your email",
      intro: "Confirm this email address to finish securing your Kipivo account.",
      bodyHtml: renderActionLink("Verify email", url),
      footnote: "If you didn't create a Kipivo account, you can safely ignore this email.",
    }),
  };
}

export function changeEmailVerification({
  url,
  newEmail,
}: {
  url: string;
  newEmail: string;
}): EmailContent {
  return {
    subject: "Confirm your new Kipivo email",
    text: `Confirm changing your Kipivo email to ${newEmail} using this link:\n${url}\nIf you didn't request this change, ignore this email.`,
    html: renderEmailLayout({
      preheader: `Confirm changing your Kipivo email to ${newEmail}.`,
      heading: "Confirm your email change",
      intro: `Use the link below to confirm updating your Kipivo account email to ${newEmail}.`,
      bodyHtml: renderActionLink("Confirm email change", url),
      footnote:
        "If you didn't request this change, ignore this email and review your account security.",
    }),
  };
}

export function deleteAccountVerification({ url }: { url: string }): EmailContent {
  return {
    subject: "Confirm deleting your Kipivo account",
    text: `Confirm permanently deleting your Kipivo account using this link:\n${url}\nIf you didn't request this, ignore this email and change your password.`,
    html: renderEmailLayout({
      preheader: "Confirm permanent deletion of your Kipivo account.",
      heading: "Delete your Kipivo account",
      intro:
        "Confirm below to permanently delete your account, personal board, files, and active sessions. This action cannot be undone.",
      bodyHtml: renderActionLink("Delete account", url, "destructive"),
      footnote:
        "If you didn't request account deletion, ignore this email and change your password immediately.",
    }),
  };
}

export function organizationInvitationEmail({
  organizationName,
  inviterName,
  role,
  url,
}: {
  organizationName: string;
  inviterName: string;
  role: string;
  url: string;
}): EmailContent {
  return {
    subject: `Join ${organizationName} on Kipivo`,
    text: `${inviterName} invited you to join ${organizationName} as ${role}.\n${url}\nIf you weren't expecting this invitation, ignore this email.`,
    html: renderEmailLayout({
      preheader: `${inviterName} invited you to join ${organizationName} on Kipivo.`,
      heading: `Join ${organizationName}`,
      intro: `${inviterName} invited you to join ${organizationName} as ${role}. Open the link below to accept or decline this invitation.`,
      bodyHtml: renderActionLink("Review invitation", url),
      footnote: "If you weren't expecting this invitation, you can safely ignore this email.",
    }),
  };
}
