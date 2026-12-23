import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

// Writes only when explicitly enabled against a disposable copy.
test.skip(
  process.env.WIKI_TEST_DISPOSABLE !== "1" ||
    !process.env.WIKI_TEST_STAFF_PASSWORD,
  "需要隔离测试库和审核账号",
);
const current = (p: Page) =>
  p.locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)").last();
const shot = async (p: Page, name: string) => {
  if (process.env.SCREEN_DIR)
    await p.screenshot({ path: `${process.env.SCREEN_DIR}/${name}.png` });
};
test("注册、提交、审核发布与详情再编辑", async ({ page }) => {
  const id = randomUUID();
  const name = "测试品牌-" + id.slice(0, 8);
  const view = current(page);
  const button = (name: string) =>
    view.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/work");
  await button("用邮箱注册").click();
  await view.getByLabel("邮箱").fill(`${id}@example.org`);
  await view.getByLabel("密码").fill("Test-Phrase!" + randomUUID().slice(0, 8));
  await button("注册并登录").click();
  await view.getByText("新增品牌", { exact: true }).click();
  await view.getByLabel("名称 *").fill(name);
  const description = "品牌简介\n第二行";
  await view.getByLabel("品牌简介").fill(description);
  await shot(page, "brand-edit");
  await button("提交审核").click();
  await expect(view.getByText(/已提交，等待审核/)).toBeVisible();
  const find = async () =>
    (await (await page.request.get("/api/v1/catalog/")).json()).items.find(
      (x: { name: string }) => x.name === name,
    );
  expect(await find()).toBeFalsy();
  await view.getByText("提交记录", { exact: true }).click();
  await expect(view.getByText(name, { exact: true })).toBeVisible();
  await button("退出登录").click();
  await view
    .getByLabel("邮箱或用户名")
    .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
  await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
  await button("登录").click();
  await button("待审核").click();
  await view.getByText(name, { exact: true }).click();
  await expect(button("通过")).toBeVisible();
  await shot(page, "review");
  expect(
    await view
      .locator("main")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await button("通过").click();
  await expect(
    view.getByRole("status").filter({ hasText: "已通过" }),
  ).toBeVisible();
  const entry = await find();
  expect(entry).toBeTruthy();
  await view.getByText("选择已有词条").click();
  await view.getByRole("searchbox").fill(name);
  await view.getByRole("searchbox").press("Enter");
  await view.locator(".row a", { hasText: name }).first().click();
  await expect(view.locator(".brand-intro")).toContainText(description);
  await view.getByRole("link", { name: "编辑资料" }).click();
  await expect(view.getByLabel("品牌简介")).toHaveValue(description);
  await expect(view.getByLabel("名称 *")).toHaveValue(name);
  await view.getByLabel("名称 *").fill(name + "改");
  await button("提交审核").click();
  await expect(view.getByText(/已提交，等待审核/)).toBeVisible();
  await view.getByText("提交记录", { exact: true }).click();
  await view.getByText(name + "改", { exact: true }).click();
  await view.getByLabel("审核意见").fill("需要来源");
  await button("驳回").click();
  await expect(
    view.getByRole("status").filter({ hasText: "已驳回" }),
  ).toBeVisible();
  expect(await find()).toBeTruthy();
});
