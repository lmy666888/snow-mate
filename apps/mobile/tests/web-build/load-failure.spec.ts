import { expect, test } from "@playwright/test";
test("a page that cannot be downloaded says so and opens again online", async ({
  page,
  context,
}) => {
  await page.goto("/welcome");
  await page
    .getByRole("button", { name: "Explore the demo", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: "Community" })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("tab", { name: "Community" }).click();
  await expect(page.getByText("This page could not be loaded.")).toBeVisible();
  // The other tabs still work.
  await expect(page.getByRole("tab", { name: "Discover" })).toBeVisible();
  await context.setOffline(false);
  await expect(
    page.getByRole("button", { name: "Create a post", exact: true }),
  ).toBeVisible();
});
