import { describe, expect, it } from "vitest";
import { passwordResetEmail, signInCodeEmail, signInLinkEmail } from "./templates";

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
});
