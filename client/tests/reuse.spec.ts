import { test, expect, type Page } from "@playwright/test";

test.skip(
  process.env.WIKI_TEST_DISPOSABLE !== "1" ||
    !process.env.WIKI_TEST_STAFF_PASSWORD,
  "仅限隔离库",
);
async function open(page: Page, kind: string) {
  await page.goto("/work/" + kind + "/0");
  const view = page
    .locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)")
    .last();
  await view
    .getByLabel("邮箱或用户名")
    .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
  await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("登录").click();
  const choose = async (label: string, name: string) => {
    await button(label).click();
    await page.locator(".choice-row").filter({ hasText: name }).first().click();
    await expect(page.locator(".choice-panel")).toHaveCount(0);
  };
  return { view, button, choose };
}
test("滚到表单底部时，固定返回栏仍显示草稿保存状态", async ({ page }) => {
  const { view } = await open(page, "doll");
  const header = view.locator("header");
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await view.getByLabel("修改说明").fill("草稿测试" + width);
    await expect(header.getByLabel("正在保存草稿")).toBeInViewport({
      ratio: 1,
    });
    await expect(header.getByLabel("草稿已保存")).toBeInViewport({ ratio: 1 });
    await expect(view.locator("h1")).not.toBeInViewport();
  }
});
test("八款人偶：套用、撤销、仅补空白、复制和选定六款", async ({ page }) => {
  test.setTimeout(70000);
  const { view, button, choose } = await open(page, "doll");
  await expect(button("额外款")).toHaveText("待补充");
  await button("6款企划常规").click();
  await expect(view.getByLabel("概率")).toHaveValue("1/6");
  await expect(button("额外款")).toHaveText("非额外款");
  await button("撤销").click();
  await expect(button("额外款")).toHaveText("待补充");
  await button("常规").click();
  await view.getByLabel("概率").fill("1/8");
  await button("批量新增").click();
  await expect(page.getByText(/非隐藏款.*1\/8/)).toBeVisible();
  await page.getByLabel("每行一个名称").fill("甲\n乙\n丙\n丁\n戊\n己\n庚\n辛");
  await button("按名称添加").click();
  await expect(view.getByLabel("名称 *")).toHaveValue("甲");
  await button("第 2 条 乙").click();
  await expect(view.getByLabel("名称 *")).toHaveValue("乙");
  await expect(view.getByRole("img", { name: "草稿已保存" })).toBeVisible();
  await choose("批量条目", "8/8 辛");
  await expect(button("第 8 条 辛")).toBeInViewport({ ratio: 1 });
  await expect(button("第 8 条 辛")).toHaveAttribute("aria-current", "true");
  await expect(view.getByLabel("名称 *")).toHaveValue("辛");
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    expect(
      await view.locator("main").evaluate((m) => m.scrollWidth - m.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(view.getByLabel("概率")).toHaveValue("1/8");
  await choose("隐藏款", "大隐藏");
  await button("批量操作").click();
  await choose("选择模板", "6款企划常规");
  await page.getByRole("checkbox", { name: "仅填补空白" }).click();
  await button("应用至 8 个条目").click();
  await expect(button("隐藏款")).toHaveText("大隐藏");
  await expect(view.getByLabel("概率")).toHaveValue("1/8");
  await button("批量操作").click();
  await choose("选择模板", "6款企划常规");
  await button("选择目标条目").click();
  await button("反选").click();
  await button("全选").click();
  await button("7 · 庚").click();
  await button("8 · 辛").click();
  await button("完成 (6)").click();
  await button("应用至 6 个条目").click();
  await expect(button("隐藏款")).toHaveText("大隐藏");
  await choose("批量条目", "1/8 甲");
  await expect(view.getByLabel("概率")).toHaveValue("1/6");
  await button("批量操作").click();
  await choose("操作方式", "复制当前条目的部分资料");
  await button("应用至 7 个条目").click();
  await choose("批量条目", "8/8 辛");
  await expect(button("隐藏款")).toHaveText("非隐藏款");
  await expect(view.getByLabel("名称 *")).toHaveValue("辛");
  await expect(view.getByLabel("概率")).toHaveValue("1/6");
  await expect(button("提交并通过 (8)")).toBeVisible();
  await button("提交审核 (8)").click();
  await expect(view.getByText(/已提交，等待审核/)).toBeVisible();
});
test("部件模板：保存、固定、取消预填和应用", async ({ page }) => {
  const { view, button } = await open(page, "part");
  await button("部件类型").click();
  await page.locator(".choice-row").first().click();
  const type = await button("部件类型").innerText();
  await button("管理模板").click();
  await page.getByLabel("模板名称").fill("部件常用");
  await button("将当前资料保存为模板").click();
  await button("固定部件常用").click();
  await button("完成").click();
  await button("批量新增").click();
  await page.getByRole("checkbox", { name: "沿用当前条目的资料" }).click();
  await page.getByLabel("每行一个名称").fill("一\n二");
  await button("按名称添加").click();
  await expect(button("部件类型")).not.toHaveText(type);
  await button("部件常用").click();
  await expect(button("部件类型")).toHaveText(type);
  await expect(view.getByLabel("名称 *")).toHaveValue("一");
});
