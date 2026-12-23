import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("品牌只有收藏，手机二级页没有底部导航", async ({ page }) => {
  await page.goto("/entry/brand/1");
  await expect(
    page.getByRole("button", { name: "收藏", exact: true }),
  ).toBeVisible();
  await expect(page.locator("nav")).toBeHidden();
  await expect(page.getByRole("button", { name: "返回" })).toHaveText("");
  await expect(page.locator(".action-dock")).toHaveCount(0);
  await page.goto("/catalog/brand");
  await page.getByRole("button", { name: "更多操作 UFdoll" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("收藏")).toBeVisible();
  await expect(sheet.getByText(/加入方案|加入仓库/)).toHaveCount(0);
});

test("原地登录、收藏、创建和重复追加方案，不写仓库", async ({ page }) => {
  test.skip(process.env.WIKI_TEST_DISPOSABLE !== "1", "仅对隔离库写入");
  const name = "新方案 " + randomUUID().slice(0, 8);
  const modal = page.getByRole("dialog");
  const dock = page.locator(".action-dock");
  const stock: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/warehouse/") && r.method() !== "GET")
      stock.push(r.method());
  });
  await page.goto("/entry/part/4");
  await dock.getByText("加入方案").click();
  await modal.getByText("用邮箱注册").click();
  await modal.getByLabel("邮箱").fill(randomUUID() + "@example.org");
  await modal.getByLabel("密码").fill("Test!" + randomUUID());
  await modal.getByText("注册并登录").click();
  await modal.getByText("新建方案").click();
  await modal.getByLabel("方案名称").fill(name);
  await expect(modal.getByLabel("可见范围")).toHaveValue("public");
  await modal.getByText("创建并加入").click();
  await expect(modal).toHaveCount(0);
  await dock.getByText("收藏").click();
  await expect(dock.getByText("已收藏")).toBeVisible();
  await dock.getByText("已收藏").click();
  await expect(dock.getByText("收藏", { exact: true })).toBeVisible();
  await dock.getByText("加入方案").click();
  await expect(modal.getByText(/已包含/)).toBeVisible();
  await modal.getByText(name).click();
  await modal.getByText("确认加入").click();
  await expect(modal).toHaveCount(0);
  await expect(page).toHaveURL(/entry\/part\/4$/);
  const result = await (
    await page.request.get("/api/v1/outfits/?q=" + encodeURIComponent(name))
  ).json();
  const detail = await (
    await page.request.get("/api/v1/outfits/" + result.results[0].id + "/")
  ).json();
  expect(detail.items.map((i: { part: number }) => i.part)).toEqual([4, 4]);
  expect(stock).toEqual([]);
});
