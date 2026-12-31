import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.skip(process.env.WIKI_TEST_DISPOSABLE !== "1", "仅对隔离库写入");
test("详情入库、合并、筛选、公开与自定义移除", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const view = page
    .locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)")
    .last();
  const click = (name: string) => view.getByText(name, { exact: true }).click();
  const doll = (
    await (await page.request.get("/api/v1/catalog/")).json()
  ).items.find((x: { kind: string }) => x.kind === "doll");
  await page.goto("/entry/" + doll.key);
  await click("加入仓库");
  const modal = page.getByRole("dialog");
  await modal.getByText("用邮箱注册").click();
  await modal.getByLabel("邮箱").fill(randomUUID() + "@example.org");
  await modal.getByLabel("密码").fill("Test!" + randomUUID());
  await modal.getByText("注册并登录").click();
  await modal.getByLabel("数量").fill("2");
  await expect(modal.getByText("确认入库")).toBeInViewport({ ratio: 1 });
  await modal.getByText("确认入库").click();
  await expect(modal).toHaveCount(0);
  await click("加入仓库");
  await expect(modal.getByText("已拥有 · 2 件")).toBeVisible();
  await modal.getByText("确认合并").click();
  await expect(modal).toHaveCount(0);
  await view.getByRole("button", { name: "返回" }).click();
  await view.getByRole("link", { name: "仓库", exact: true }).click();
  await expect(view.getByText("已拥有 · 3 件")).toBeVisible();
  await click("入库");
  await modal.getByText("自定义入库").click();
  await view.getByLabel("名称").fill("手作兔耳");
  await view.getByLabel("照片").setInputFiles({
    name: "a.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await view.getByLabel("随仓库公开此条及备注").check();
  await click("确认入库");
  await expect(page).toHaveURL(/\/warehouse$/);
  await expect(view.getByRole("heading", { name: "我的仓库" })).toBeVisible();
  await expect(view.getByAltText("自定义图片")).toBeVisible();
  await click("仅自己可见");
  const dialog = page.getByRole("dialog");
  await dialog.getByText("开启公开").click();
  await expect(view.getByText("已拥有 · 1 件 · 公开")).toBeVisible();
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    expect(
      await view.locator("main").evaluate((x) => x.scrollWidth - x.clientWidth),
    ).toBeLessThanOrEqual(1);
    if (process.env.SCREEN_DIR)
      await page.screenshot({
        path: `${process.env.SCREEN_DIR}/stock-${width}.png`,
      });
  }
  await view.getByLabel("分类", { exact: true }).click();
  await page
    .locator(".choice-row")
    .getByText("自定义", { exact: true })
    .click();
  await expect(view.getByText("1 条记录 · 共 1 件")).toBeVisible();
  await click("手作兔耳");
  await dialog.getByText("编辑记录").click();
  await dialog.getByLabel("状态").click();
  await page.locator(".choice-row").getByText("想要", { exact: true }).click();
  await dialog.getByText("保存修改").click();
  await expect(view.getByText("想要 · 1 件 · 公开")).toBeVisible();
  await click("手作兔耳");
  await dialog.getByText("编辑记录").click();
  await dialog.getByText("移除", { exact: true }).click();
  await dialog.getByText("确认移除").click();
  await expect(view.getByText("没有符合条件的记录")).toBeVisible();
  await view.getByRole("link", { name: "我的", exact: true }).click();
  await click("设置");
  await click("退出登录");
  await expect(view.getByText("登录 / 注册")).toBeVisible();
});
