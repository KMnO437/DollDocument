import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
test.skip(
  process.env.WIKI_TEST_DISPOSABLE !== "1" ||
    !process.env.WIKI_TEST_STAFF_PASSWORD,
  "仅限隔离库",
);
test("批量录入、本机草稿、部分成功、撤回重提和自审", async ({ page }) => {
  const name = "工作台-" + randomUUID().slice(0, 8);
  const view = page
    .locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)")
    .last();
  const button = (name: string) =>
    view.getByRole("button", { name, exact: true });
  const login = async () => {
    await view
      .getByLabel("邮箱或用户名")
      .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
    await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
    await button("登录").click();
  };
  await page.goto("/work/brand/0");
  await login();
  await button("批量新增").click();
  await page.getByLabel("每行一个名称").fill(`${name}甲\n${name}乙`);
  await page.getByText("按名称添加").click();
  await expect(view.getByLabel("批量条目")).toBeVisible();
  await page.reload();
  await login();
  await expect(view.getByLabel("名称 *")).toHaveValue(name + "甲");
  await button("批量条目").click();
  await page.getByRole("dialog").getByText("2/2 " + name + "乙").click();
  await view.getByLabel("名称 *").clear();
  await button("提交审核 (2)").click();
  await expect(view.getByText(/已提交 1 条，剩余 1 条/)).toBeVisible();
  await view.getByLabel("名称 *").fill(name + "乙");
  await button("提交并通过").click();
  await expect(view.getByText(/已提交并通过/)).toBeVisible();
  await view.getByText("提交记录").click();
  await view.getByText(name + "甲", { exact: true }).click();
  await button("撤回提交").click();
  await page.getByRole("dialog").getByText("确认撤回").click();
  await view.getByText(name + "甲", { exact: true }).click();
  await view.getByText("修改重提").click();
  await expect(view.getByLabel("名称 *")).toHaveValue(name + "甲");
  await button("提交并通过").click();
  await expect(view.getByText(/已提交并通过/)).toBeVisible();
});

test("多图创建与筛选后的连续审核", async ({ page }) => {
  const view = page
    .locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)")
    .last();
  const button = (name: string) =>
    view.getByRole("button", { name, exact: true });
  const prefix = "多图-" + randomUUID().slice(0, 8);
  await page.goto("/work/brand/0");
  await view
    .getByLabel("邮箱或用户名")
    .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
  await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
  await button("登录").click();
  await button("批量新增").click();
  await page
    .getByRole("dialog")
    .locator("input[type=file]")
    .setInputFiles(
      ["甲", "乙"].map((suffix) => ({
        name: prefix + suffix + ".png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
      })),
    );
  await expect(view.getByLabel("名称 *")).toHaveValue(prefix + "甲");
  await button("提交审核 (2)").click();
  await expect(view.getByText(/已提交，等待审核/)).toBeVisible();
  await view.getByText("提交记录").click();
  await button("审核管理").click();
  await view.getByRole("searchbox").fill(prefix);
  await expect(view.getByText("共 2 条", { exact: true })).toBeVisible();
  await view.getByText(prefix + "乙", { exact: true }).click();
  await button("连续审核：关").click();
  await button("通过").click();
  await expect(
    view.getByText(prefix + "甲", { exact: true }).first(),
  ).toBeVisible();
  await view.getByLabel("审核意见").fill("资料重复");
  await button("驳回").click();
  await expect(view.getByText("暂无提交记录")).toBeVisible();
});
