import { describe, expect, it } from "vitest";
import {
  changeEmailVerification,
  deleteAccountVerification,
  organizationInvitationEmail,
  passwordResetEmail,
  signInCodeEmail,
  signInLinkEmail,
  verifyEmail,
} from "./templates";

describe("email templates", () => {
  it("renders the sign-in link template with matching text and html", () => {
    const url = "https://kipivo.example/api/auth/magic-link/verify?token=abc&next=/workbench";
    const email = signInLinkEmail({ url });

    expect(email.subject).toBe("Sign in to Kipivo");
    expect(email.text.split("\n")[1]).toBe(url);
    expect(email.html).toContain(
      'href="https://kipivo.example/api/auth/magic-link/verify?token=abc&amp;next=/workbench"',
    );
    expect(email.html).toContain("Sign in to Kipivo");
  });

  it("renders the sign-in code template and escapes HTML characters", () => {
    const email = signInCodeEmail({ code: "482910" });

    expect(email.subject).toBe("Your Kipivo sign-in code");
    expect(email.text).toContain("482910");
    expect(email.html).toContain("482910");

    const escaped = signInCodeEmail({ code: '<script>alert("x")</script>' });
    expect(escaped.html).not.toContain("<script>");
    expect(escaped.html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });

  it("renders the password reset template and blocks non-http href schemes", () => {
    const url = "https://kipivo.example/reset-password#secret-token";
    const email = passwordResetEmail({ url });

    expect(email.subject).toBe("Reset your Kipivo password");
    expect(email.text.split("\n")[1]).toBe(url);
    expect(email.html).toContain(`href="${url}"`);

    const unsafe = passwordResetEmail({ url: "javascript:alert(1)" });
    expect(unsafe.html).not.toContain("href=");
  });

  it("renders verify, change-email, and delete-account templates safely", () => {
    const verify = verifyEmail({ url: "https://kipivo.example/api/auth/verify-email?token=v1" });
    expect(verify.subject).toBe("Verify your Kipivo email");
    expect(verify.text.split("\n")[1]).toBe(
      "https://kipivo.example/api/auth/verify-email?token=v1",
    );
    expect(verify.html).toContain("Verify email");

    const change = changeEmailVerification({
      url: "https://kipivo.example/api/auth/verify-email?token=c1",
      newEmail: "new+<b>@example.com",
    });
    expect(change.subject).toBe("Confirm your new Kipivo email");
    expect(change.html).toContain("new+&lt;b&gt;@example.com");
    expect(change.html).not.toContain("<b>");

    const del = deleteAccountVerification({
      url: "https://kipivo.example/api/auth/delete-user/callback?token=d1",
    });
    expect(del.subject).toBe("Confirm deleting your Kipivo account");
    expect(del.html).toContain("#B42318");
    expect(del.html).toContain("Delete account");

    const invite = organizationInvitationEmail({
      organizationName: "Acme <Labs>",
      inviterName: "Alex",
      role: "admin",
      url: "https://kipivo.example/invitations/inv-123",
    });
    expect(invite.subject).toBe("Join Acme <Labs> on Kipivo");
    expect(invite.text.split("\n")[1]).toBe("https://kipivo.example/invitations/inv-123");
    expect(invite.html).toContain("Acme &lt;Labs&gt;");
    expect(invite.html).not.toContain("<Labs>");
    expect(invite.html).toContain("Review invitation");
  });
});
