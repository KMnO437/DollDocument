import { test, expect } from "@playwright/test";

test("部件视图只读，保留来源，不展开企划或推测用量", async ({ page }) => {
  const entry = (key: string, name: string, parents: string[] = []) => ({
    key,
    kind: key.split("/")[0],
    name,
    parents,
    fields: {},
    sources: {},
  });
  const items = [
    entry("project/1", "春日系列"),
    entry("doll/1", "小兔", ["project/1"]),
    entry("doll/2", "小熊"),
    entry("doll/3", "小鹿"),
    entry("part/1", "蝴蝶结", ["doll/1", "doll/2"]),
    entry("part/2", "企划赠品", ["project/1"]),
  ];
  const rows = ["doll/1", "doll/2", "part/1", "project/1", "doll/3"].map(
    (key, i) => ({
      id: i + 1,
      target_type: key.split("/")[0],
      target_id: Number(key.split("/")[1]),
      target_available: true,
      status: i === 1 ? "wanted" : "owned",
      quantity: i + 2,
      note: "",
      custom_name: "",
      custom_category: "",
      is_public: false,
    }),
  );
  const calls: string[] = [];
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(route.request().method() + " " + path);
    const response: Record<string, unknown> = {
      "/api/v1/catalog/": { items, metrics: {} },
      "/api/v1/account/login/": { name: "小白", token: "mock", staff: false },
      "/api/v1/me/": { is_warehouse_public: false },
      "/api/v1/warehouse/": { results: rows, next: null },
    };
    return path in response
      ? route.fulfill({ json: response[path] })
      : route.abort();
  });
  await page.goto("/warehouse");
  await page.getByLabel("邮箱或用户名").fill("demo");
  await page.getByLabel("密码").fill("mock");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  const records = page.locator(".stock-row");
  await expect(records).toHaveCount(5);
  const original = await records.allTextContents();
  calls.length = 0;
  await page.getByRole("button", { name: "部件总览", exact: true }).click();
  const parts = page.getByRole("region", { name: "部件浏览" });
  await expect(records).toHaveCount(1);
  await expect(parts.getByRole("link", { name: "蝴蝶结" })).toBeVisible();
  await expect(parts).toContainText("小兔 · 已拥有 2 只人偶");
  await expect(parts).toContainText("小熊 · 想要 3 只人偶");
  await expect(parts).toContainText("独立入库 · 已拥有 4 件");
  await expect(parts).toContainText("小鹿");
  await expect(parts).not.toContainText("企划赠品");
  await expect(parts.locator("button:not(.choice-trigger)")).toHaveCount(0);
  await expect(page.getByText("自定义入库")).toHaveCount(0);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
    if (process.env.SCREEN_DIR)
      await page.screenshot({
        path: `${process.env.SCREEN_DIR}/parts-${width}.png`,
      });
  }
  await parts.getByLabel("部件来源").click();
  await page
    .locator(".choice-row")
    .getByText("人偶内含", { exact: true })
    .click();
  await expect(parts).not.toContainText("独立入库 ·");
  await parts.getByLabel("来源状态").click();
  await page.locator(".choice-row").getByText("想要", { exact: true }).click();
  await expect(parts).not.toContainText("小兔");
  await expect(parts).toContainText("小熊");
  await parts.getByRole("searchbox").fill("不存在");
  await expect(records).toHaveCount(0);
  await page.getByRole("button", { name: "入库记录" }).click();
  expect(await records.allTextContents()).toEqual(original);
  expect(calls).toEqual([]);
});
