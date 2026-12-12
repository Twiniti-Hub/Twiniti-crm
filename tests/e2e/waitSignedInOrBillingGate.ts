import { expect, type Page } from "@playwright/test";
import { waitForAuthenticatedShell } from "./fixtures";

const BILLING_GATE_HEADING = "Activate your client workspace";

export async function waitForSignedInShellOrBillingGate(page: Page, timeoutMs = 90_000): Promise<"shell" | "billing-gate"> {
  let outcome: "shell" | "billing-gate" | "" = "";
  await expect.poll(async () => {
    const url = page.url();
    if (/\/billing(?:[/?#]|$)/.test(url)) {
      const heading = page.getByRole("heading", { name: BILLING_GATE_HEADING, exact: true });
      if (await heading.isVisible().catch(() => false)) {
        outcome = "billing-gate";
        return outcome;
      }
    }

    if (/\/sign-in(?:[/?#]|$)/.test(url)) {
      return "";
    }

    const signOut = page.getByRole("button", { name: "Sign out", exact: true });
    if (!(await signOut.isVisible().catch(() => false))) {
      return "";
    }

    const marketingNav = page.getByRole("navigation", { name: "Primary navigation" });
    if (await marketingNav.isVisible().catch(() => false)) {
      return "";
    }

    outcome = "shell";
    return outcome;
  }, { timeout: timeoutMs, intervals: [500, 1000, 2000, 5000] }).toMatch(/^(shell|billing-gate)$/);

  if (outcome === "billing-gate") {
    await expect(page).toHaveURL(/\/billing(?:[/?#]|$)/);
    await expect(page.getByRole("heading", { name: BILLING_GATE_HEADING, exact: true })).toBeVisible();
    return "billing-gate";
  }

  await waitForAuthenticatedShell(page);
  return "shell";
}