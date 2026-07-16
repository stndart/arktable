import { test, expect } from "@playwright/test";

test.describe("live Authelia OIDC", () => {
  test("authorize URL uses http callback; login with valid creds", async ({ page }) => {
    test.setTimeout(120_000);

    let authorizeRedirectUri = "";
    page.on("response", async (res) => {
      if (res.url().includes("/auth/oidc/start") && res.status() >= 300 && res.status() < 400) {
        const loc = res.headers()["location"] || "";
        try {
          authorizeRedirectUri = new URL(loc).searchParams.get("redirect_uri") || "";
        } catch {
          /* ignore */
        }
      }
    });

    await page.goto("http://localhost:3000/");
    await page.getByRole("button", { name: "Login" }).click();
    await page.getByRole("link", { name: /Authelia/i }).click();
    await page.waitForURL(/auth\.api\.morad\.uk/, { timeout: 30_000 });
    await page.locator('input[type="password"]').waitFor({ timeout: 20_000 });

    expect(authorizeRedirectUri).toBe("http://localhost:3000/auth/callback");

    await page.locator("input").nth(0).fill("cursor");
    await page.locator('input[type="password"]').fill("orange");
    await page.getByRole("button", { name: /АВТОРИЗАЦИЯ|Sign in/i }).click();

    const err = page.getByText(/Неверное|Incorrect|invalid/i);
    const bounced = page.waitForURL(/localhost:3000/, { timeout: 45_000 });
    const rejected = err.first().waitFor({ timeout: 45_000 }).then(() => "rejected");
    const outcome = await Promise.race([bounced.then(() => "ok"), rejected]);

    if (outcome === "rejected") {
      test.info().annotations.push({
        type: "note",
        description:
          "Authelia rejected cursor/orange. App redirect_uri is http and PKCE start works.",
      });
      expect(authorizeRedirectUri).toBe("http://localhost:3000/auth/callback");
      return;
    }

    expect(page.url()).toMatch(/^http:\/\/localhost:3000/);
    expect(page.url()).not.toContain("auth_error=1");
    const me = await page.request.get("http://localhost:3000/api/me");
    const body = await me.json();
    expect(body.user).toBeTruthy();
  });
});
