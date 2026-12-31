import { test, expect } from "@playwright/test";

test("品牌档案、独立横滑与编辑浮钮", async ({ page }) => {
  await page.goto("/entry/brand/2");
  const profile = page.locator(".brand-profile");
  await expect(profile.getByRole("heading")).toContainText("潘妮的宝盒");
  const brand = await (await page.request.get("/api/v1/brands/2/")).json();
  if (brand.established_at) await expect(profile.locator("time")).toBeVisible();
  else
    await expect(profile.locator(".brand-facts dd").first()).toHaveText(
      "暂无资料",
    );
  await expect(profile.getByRole("link")).toHaveCount(brand.accounts.length);
  await expect(page.locator(".brand-detail h2")).toHaveText([
    "关联企划",
    "关联人偶",
    "关联部件",
  ]);
  await expect(page.locator("article table")).toHaveCount(0);
  const edit = page.getByRole("link", { name: "编辑资料" });
  await expect(edit).toHaveText("");
  await expect(edit).toHaveAttribute("href", "/work/brand/2");
  const tracks = page.locator(".related-track");
  await tracks.first().evaluate((el) => (el.scrollLeft = 180));
  await expect
    .poll(() => tracks.first().evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(50);
  expect(await tracks.last().evaluate((el) => el.scrollLeft)).toBe(0);
  await expect(edit).toHaveCSS("opacity", "1");
  for (const [y, opacity] of [
    [120, "0"],
    [70, "1"],
    [110, "0"],
    [0, "1"],
  ] as const) {
    await page.locator("main").evaluate((el, y) => (el.scrollTop = y), y);
    await expect(edit).toHaveCSS("opacity", opacity);
  }
  const projectCount = await tracks.first().locator('a[href^="/entry/project/"]').count();
  await expect(tracks.first().locator('a[href^="/work/project/0"]')).toHaveCount(1);
  await page.getByRole("button", { name: "全部企划" }).click();
  await expect(page.getByRole("dialog").getByRole("link")).toHaveCount(
    projectCount,
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 844 });
  await page.getByRole("button", { name: "下一组企划" }).click();
  await expect
    .poll(() => tracks.first().evaluate((el) => el.scrollLeft))
    .toBeGreaterThan(450);
  await edit.click();
  await expect(page).toHaveURL(/work\/brand\/2/);
});

test("空头像和基础资料保留位置", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/entry/brand/1");
  await expect(page.getByRole("img", { name: "暂无品牌头像" })).toBeVisible();
  await expect(page.locator(".brand-facts dd")).toHaveText([
    "暂无资料",
    "暂无资料",
  ]);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});
