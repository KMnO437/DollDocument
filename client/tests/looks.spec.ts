import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.skip(process.env.WIKI_TEST_DISPOSABLE !== "1", "仅对隔离库写入");
test("公开方案、重复部件、照片、点赞收藏与转私密", async ({ page }) => {
  test.setTimeout(60000);
  const name = "小兔的周末 " + randomUUID().slice(0, 6);
  const view = page
    .locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)")
    .last();
  const click = (name: string) => view.getByText(name, { exact: true }).click();
  const shot = async (label: string) => {
    if (process.env.SCREEN_DIR)
      await page.screenshot({ path: `${process.env.SCREEN_DIR}/${label}.png` });
  };
  await page.setViewportSize({ width: 320, height: 790 });
  await page.goto("/");
  await click("方案");
  await click("新建方案");
  await click("用邮箱注册");
  await view.getByLabel("邮箱").fill(randomUUID() + "@example.org");
  await view.getByLabel("密码").fill("Test!" + randomUUID());
  await click("注册并登录");
  await view.getByLabel("方案名称").fill(name);
  await expect(view.getByLabel("可见范围")).toHaveText("公开");
  await view.getByLabel("介绍").fill("浅色蝴蝶结配米白裙子。");
  const image = {
    name: "a.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  };
  await view.getByLabel("方案封面").setInputFiles(image);
  for (let i = 0; i < 2; i++) {
    await click("图鉴部件");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("搜索部件").fill("小小兔兽体");
    await dialog.locator(".look-picker button").first().click();
  }
  await click("自定义条目");
  await view.getByLabel("条目名称").fill("米白裙子");
  await view.getByLabel("条目照片").setInputFiles(image);
  await view.getByLabel("数量").last().fill("2");
  await view.getByLabel("上移").last().click();
  await expect(view.getByText("发布方案", { exact: true })).toBeInViewport({
    ratio: 1,
  });
  await shot("composer");
  await click("发布方案");
  await expect(view.getByRole("heading", { name })).toBeVisible();
  await expect(view.locator(".look-line")).toHaveCount(3);
  await expect(view.locator(".look-line").nth(1)).toContainText("米白裙子 × 2");
  const url = page.url().replace("/looks/", "/api/v1/outfits/") + "/";
  expect((await page.request.get(url)).status()).toBe(200);
  await click("点赞 0");
  await click("收藏 0");
  await expect(view.getByText("已点赞 1")).toBeVisible();
  await expect(view.getByText("已收藏 1")).toBeVisible();
  await shot("look-detail");
  await view.locator(".look-line a").first().click();
  await click("相关方案");
  await expect(view.locator(".look-context")).toContainText("小小兔兽体");
  await expect(view.getByText(name)).toBeVisible();
  await click("查看全部");
  await expect(view.locator(".look-context")).toHaveCount(0);
  await click("已收藏");
  await expect(view.getByText(name)).toBeVisible();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    expect(
      await view.locator("main").evaluate((x) => x.scrollWidth - x.clientWidth),
    ).toBeLessThanOrEqual(1);
    await shot(`looks-${width}`);
  }
  await click(name);
  await click("编辑方案");
  await view.getByLabel("可见范围").click();
  await page
    .locator(".choice-row")
    .getByText("仅自己可见", { exact: true })
    .click();
  await click("保存为私密");
  await expect(view.getByText(/· 仅自己可见/)).toBeVisible();
  await expect(view.locator(".look-cover img")).toHaveAttribute(
    "src",
    /^data:image/,
  );
  expect((await page.request.get(url)).status()).toBe(404);
  await view.getByRole("button", { name: "返回" }).click();
  await click("我的方案");
  await click(name);
  await click("删除");
  await page.getByRole("dialog").getByText("确认删除").click();
  await expect(page).toHaveURL(/\/looks$/);
  await click("我的方案");
  await expect(view.getByText("还没有创建方案")).toBeVisible();
});
