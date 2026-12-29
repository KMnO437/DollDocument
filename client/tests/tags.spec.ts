import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.skip(
  process.env.WIKI_TEST_DISPOSABLE !== "1" ||
    !process.env.WIKI_TEST_STAFF_PASSWORD,
  "需要隔离测试库和审核账号",
);
test("标签支持、长按点踩、固定及新词审核", async ({ page }) => {
  const view = page
    .locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)")
    .last();
  const dialog = page.getByRole("dialog");
  const login = async () => {
    await page
      .getByLabel("邮箱或用户名")
      .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
    await page.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
    await page.getByRole("button", { name: "登录", exact: true }).click();
  };
  await page.goto("/entry/part/4");
  await view.getByText("添加标签").click();
  await login();
  const option = dialog.locator(".tag-options button").first();
  const added = await option.locator("span").innerText();
  const initial = await view.locator(".tag-chip").count();
  await option.click();
  const chip = view.locator(".tag-chip").filter({ hasText: added });
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(chip.locator("b")).toHaveText("1");
  await chip.click({ delay: 650 });
  await dialog.getByText("点踩", { exact: true }).click();
  await expect(chip.locator("b")).toHaveText("0");
  await chip.click();
  await expect(chip.locator("b")).toHaveText("1");
  await chip.click();
  await expect(chip.locator("b")).toHaveText("0");
  const name = "标签" + randomUUID().slice(0, 8);
  await view.getByText("添加标签").click();
  await dialog.getByLabel("标签名称").fill(name);
  await dialog.getByLabel("标签类别").click();
  await page.locator(".choice-row").getByText("其他", { exact: true }).click();
  await dialog.getByText("提交新词").click();
  await expect(view.getByText("新标签已提交，等待审核")).toBeVisible();
  await expect(view.locator(".tag-chip")).toHaveCount(initial + 1);
  await view.getByRole("link", { name: "编辑资料" }).click();
  await view.getByLabel("固定标签").click();
  await expect(dialog.locator(".choice-row")).toHaveCount(initial + 1);
  await dialog
    .locator(".choice-row")
    .getByText(added.slice(1), { exact: true })
    .click();
  await dialog.getByRole("button", {name: /^完成/}).click();
  await view.getByText("提交审核").click();
  await view.getByText("提交记录", { exact: true }).click();
  await view.getByRole("button", { name: "待审核", exact: true }).click();
  await view.getByText(name, { exact: true }).click();
  await view.getByRole("button", { name: "通过", exact: true }).click();
  await expect(view.getByText("已通过", { exact: true }).first()).toBeVisible();
  await view.locator(".edit-record").first().locator("button").first().click();
  await view.getByRole("button", { name: "通过", exact: true }).click();
  await expect(
    view.locator(".edit-record").filter({ hasText: "编辑部件" }),
  ).toHaveCount(0);
  await page.goto("/entry/part/4");
  await expect(chip.locator('[aria-label="固定标签"]')).toHaveCount(1);
  await expect(
    view.locator(".tag-chip").filter({ hasText: name }),
  ).toContainText(name + "1");
});
