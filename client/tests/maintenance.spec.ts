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
test("四类词条主图在首项，支持上传、预览、更换和移除", async ({ page }) => {
  const view = current(page);
  await page.goto("/work");
  await view
    .getByLabel("邮箱或用户名")
    .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
  await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
  await view.getByRole("button", { name: "登录", exact: true }).click();
  const image = {
    name: "cover.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64",
    ),
  };
  for (const [kind, width] of [
    ["品牌", 320],
    ["人偶", 390],
    ["企划", 768],
    ["部件", 1440],
  ] as const) {
    await page.setViewportSize({ width, height: 820 });
    await view.getByRole("button", { name: "新增", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByText("新增" + kind, { exact: true })
      .click();
    const cover = view.locator(".edit-cover");
    await expect(cover).toBeVisible();
    await expect(view.getByText("退出登录")).toHaveCount(0);
    const save = view.getByRole("button", { name: "提交审核" });
    await expect(save.locator("svg")).toBeVisible();
    await expect(save).toBeInViewport({ ratio: 1 });
    await view.locator("main").evaluate((m) => (m.scrollTop = m.scrollHeight));
    await expect(save).toBeInViewport({ ratio: 1 });
    const bottom = await save.evaluate(
      (b) => innerHeight - b.getBoundingClientRect().bottom,
    );
    expect(bottom).toBeLessThan(20);
    expect(
      await view
        .getByLabel("修改说明")
        .evaluate(
          (e) =>
            e.getBoundingClientRect().bottom <=
            e
              .closest("form")!
              .querySelector(".save-bar")!
              .getBoundingClientRect().top,
        ),
    ).toBeTruthy();
    await view.locator("main").evaluate((m) => (m.scrollTop = 0));
    await expect(cover.locator(".cover-picker")).toHaveCSS(
      "border-top-style",
      "dashed",
    );
    await cover.getByLabel("上传主图").setInputFiles(image);
    await cover.getByLabel("预览主图").click();
    await expect(page.getByRole("dialog").locator("img")).toBeVisible();
    await page.getByRole("dialog").getByLabel("关闭").click();
    await cover.getByLabel("编辑主图").click();
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "更换主图" }).click();
    await (await chooser).setFiles(image);
    await cover.getByLabel("编辑主图").click();
    await page.getByRole("button", { name: "移除主图" }).click();
    await expect(cover.getByLabel("上传主图")).toBeAttached();
    await page.goBack();
  }
});
test("词条搜索、嵌套返回和部件多选保留编辑内容", async ({ page }) => {
  const view = current(page);
  await page.goto("/work");
  await view
    .getByLabel("邮箱或用户名")
    .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
  await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
  await view.getByRole("button", { name: "登录", exact: true }).click();
  await view.getByRole("button", { name: "新增", exact: true }).click();
  await page.getByRole("dialog").getByText("新增人偶", { exact: true }).click();
  await view.getByLabel("名称 *").fill("保留输入");
  const dialog = page.getByRole("dialog");
  await view.getByRole("button", { name: "批量新增" }).click();
  await expect(dialog.getByLabel("批量上传主图")).toHaveCSS("opacity", "0");
  await expect(dialog.locator(".cover-picker")).toBeVisible();
  await dialog.getByLabel("关闭").click();
  async function pick(label: string, option: string) {
    const trigger = view.getByRole("button", { name: label, exact: true });
    await trigger.click();
    await dialog
      .locator(".choice-row")
      .filter({ hasText: new RegExp(`^${option}$`) })
      .click();
    await expect(trigger).toHaveText(option);
  }
  await pick("隐藏款", "大隐藏");
  await pick("隐藏款", "小隐藏");
  await pick("吊卡", "非吊卡款");
  await pick("盲盒款", "盲盒款");
  await view.getByLabel("概率").fill("1/6");
  await pick("盲盒款", "非盲盒款");
  await expect(view.getByLabel("概率")).toHaveCount(0);
  await pick("盲盒款", "盲盒款");
  await expect(view.getByLabel("概率")).toHaveValue("");
  await view.getByRole("button", { name: "所属企划" }).click();
  await page.getByRole("button", { name: "品牌筛选" }).click();
  await expect(
    page.getByRole("searchbox", { name: "搜索品牌筛选" }),
  ).toBeVisible();
  await page.goBack();
  const search = page.getByRole("searchbox", { name: "搜索所属企划" });
  await search.fill("不存在的测试名称");
  await expect(page.getByText("没有匹配的选项")).toBeVisible();
  await search.clear();
  await page.locator(".choice-row").first().click();
  await expect(view.getByLabel("名称 *")).toHaveValue("保留输入");
  const project = view.getByRole("button", { name: "所属企划" });
  await expect(project.locator(".thumb")).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    const centers = await project.evaluate((button) =>
      Array.from(button.children, (child) => {
        const rect = child.getBoundingClientRect();
        return rect.top + rect.height / 2;
      }),
    );
    expect(centers).toHaveLength(3);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(2);
  }
  await view.getByRole("button", { name: "关联部件" }).click();
  await page.locator(".choice-row").first().click();
  await page.getByRole("searchbox").fill("不存在的测试名称");
  await page.getByText("查看已选 (1)").click();
  await expect(page.locator(".choice-row")).toHaveCount(1);
  await page.getByText("完成 (1)").click();
  await expect(view.getByRole("button", { name: "关联部件" })).toHaveText(
    "已选 1 项",
  );
});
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
  await view.getByRole("button", { name: "新增", exact: true }).click();
  await page.getByRole("dialog").getByText("新增品牌", { exact: true }).click();
  await view.getByLabel("名称 *").fill(name);
  const description = "品牌简介\n第二行";
  await view.getByLabel("品牌简介").fill(description);
  await shot(page, "brand-edit");
  await button("提交审核").click();
  await expect(view.getByText(/已提交，等待审核/)).toBeVisible();
  await expect(view.locator(".edit-receipt svg")).toBeVisible();
  const find = async () =>
    (await (await page.request.get("/api/v1/catalog/")).json()).items.find(
      (x: { name: string }) => x.name === name,
    );
  expect(await find()).toBeFalsy();
  await view.getByText("提交记录", { exact: true }).click();
  await expect(view.getByText(name, { exact: true })).toBeVisible();
  await page.reload();
  await view
    .getByLabel("邮箱或用户名")
    .fill(process.env.WIKI_TEST_STAFF || "b_test_staff");
  await view.getByLabel("密码").fill(process.env.WIKI_TEST_STAFF_PASSWORD!);
  await button("登录").click();
  await button("审核管理").click();
  await view.getByRole("searchbox").fill(name);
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
  await button("资料编辑").click();
  await view.getByRole("searchbox").fill(name);
  await view.getByRole("searchbox").press("Enter");
  await view.locator(".row a", { hasText: name }).first().click();
  await expect(view.getByLabel("品牌简介")).toBeVisible();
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
