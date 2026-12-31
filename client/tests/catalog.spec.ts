import { test, expect, type Page } from "@playwright/test";
const current = (p: Page) =>
  p.locator(".ion-page:not(.ion-page-hidden):not(.ion-page-invisible)").last();
const shot = async (p: Page, name: string) => {
  if (process.env.SCREEN_DIR)
    await p.screenshot({ path: process.env.SCREEN_DIR + "/" + name + ".png" });
};
test("关联轮播末尾可新增对应实体", async ({ page: p }) => {
  await p.goto("/");
  await expect(p.locator(".card-brand").first()).toBeVisible();
  await expect(p.locator(".related-add")).toHaveCount(0);
  await p.locator(".card-brand").first().click();
  const links = current(p).locator(".related-track > .related-add:last-child");
  await expect(links).toHaveText(["添加企划", "添加人偶", "添加部件"]);
  for (const [i, kind] of ["project", "doll", "part"].entries()) {
    await expect(links.nth(i)).toHaveAttribute(
      "href",
      new RegExp(`^/work/${kind}/0\\?from=brand%2F\\d+$`),
    );
  }
  await links.first().click();
  await expect(p).toHaveURL(/\/work\/project\/0\?from=brand%2F\d+$/);
  await expect(current(p).getByRole("heading", { name: "登录" })).toBeVisible();
});
test("真实搜索、同名区分、关系跳转和返回", async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("searchbox").fill("小小兔兽体");
  await p.getByRole("searchbox").press("Enter");
  await expect(p).toHaveURL(/catalog/);
  await expect(
    current(p).locator(".row strong", { hasText: "小小兔兽体" }).first(),
  ).toBeVisible();
  await shot(p, "search");
  await current(p).locator(".row a", { hasText: "街头出游" }).first().click();
  await expect(current(p).getByText("17.3", { exact: true })).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await p.setViewportSize({ width, height: 810 });
    const link = current(p).locator(".parents a", { hasText: "街头出游" });
    expect(
      await link.evaluate((a) => {
        const dt = a.closest("dd")!.previousElementSibling!;
        const range = document.createRange();
        range.selectNodeContents(a.firstChild!);
        const label = document.createRange();
        label.selectNodeContents(dt);
        return Math.abs(
          label.getBoundingClientRect().top - range.getClientRects()[0].top,
        );
      }),
    ).toBeLessThan(2);
  }
  await p.setViewportSize({ width: 390, height: 844 });
  await shot(p, "part");
  await current(p).locator(".parents a", { hasText: "街头出游" }).click();
  await expect(
    current(p).getByRole("heading", { name: "关联部件" }),
  ).toBeVisible();
  await current(p).getByRole("button", { name: "返回" }).click();
  await expect(current(p).getByText("17.3", { exact: true })).toBeVisible();
  await current(p).getByRole("button", { name: "返回" }).click();
  await expect(current(p).getByRole("searchbox")).toHaveValue("小小兔兽体");
});
test("筛选、对比、清除和最近浏览", async ({ page: p }) => {
  await p.goto("/");
  await current(p).getByRole("link", { name: "部件", exact: true }).click();
  await current(p).getByRole("button", { name: "筛选" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "测量项目" }).click();
  await p.locator(".choice-row").getByText("肩宽", { exact: true }).click();
  await p.getByLabel("最小值").fill("16");
  await p.getByLabel("最大值").fill("20");
  await p.getByRole("button", { name: "查看结果" }).click();
  await expect(current(p).locator(".metric").first()).toContainText("肩宽");
  for (const n of [0, 1]) {
    await current(p).locator(".row a").nth(n).click();
    await current(p).getByRole("button", { name: "加入对比" }).click();
    await current(p).getByRole("button", { name: "返回" }).click();
    await expect(current(p).locator(".chip")).toContainText("16");
  }
  await current(p).getByRole("link", { name: "尺寸对比" }).click();
  await expect(current(p).locator("thead th")).toHaveCount(3);
  await expect(current(p).locator("td .high").first()).toBeVisible();
  await shot(p, "compare");
  await current(p).locator("thead button").first().click();
  await expect(current(p).locator("td .high")).toHaveCount(0);
  await current(p).getByRole("button", { name: "返回" }).click();
  await current(p).getByRole("button", { name: "返回" }).click();
  await current(p).locator('nav a[href="/me"]').click();
  await current(p).getByText("最近浏览").click();
  await expect(current(p).locator(".row")).toHaveCount(2);
  await current(p).getByText("清空").click();
  await p.getByText("确认清空").click();
  await expect(current(p).getByText("还没有浏览记录")).toBeVisible();
});
test("首次加载显示进度，选择部件类型后更新当前地址", async ({ page: p }) => {
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await p.route("**/api/v1/catalog/", async (route) => {
    await ready;
    await route.continue();
  });
  await p.goto("/");
  try {
    await expect(p.locator(".loading-ring").first()).toBeVisible();
  } finally {
    release();
  }
  await current(p).getByRole("link", { name: "部件", exact: true }).click();
  await current(p).getByRole("button", { name: "部件类型" }).click();
  await p.locator(".choice-row").nth(1).click();
  await expect(p).toHaveURL(/type=/);
  await expect(p.locator(".loading-ring")).toHaveCount(0);
});
test("图鉴类型、筛选浮层与弱网缓存", async ({ page: p }) => {
  await p.goto("/");
  await p.getByRole("link", { name: "人偶", exact: true }).click();
  await expect(current(p).locator(".entity-grid .related-card")).toHaveCount(6);
  await current(p).getByRole("button", { name: "返回" }).click();
  await current(p).getByRole("link", { name: "部件", exact: true }).click();
  await expect(current(p).locator(".count")).toContainText("201");
  await current(p).getByRole("button", { name: "筛选" }).click();
  await p.getByRole("dialog").getByRole("button", { name: "测量项目" }).click();
  await p.getByRole("searchbox", { name: "搜索测量项目" }).fill("腰");
  await p.locator(".choice-row").getByText("腰围", { exact: true }).click();
  await p.getByLabel("最大值").fill("60");
  await p.getByRole("button", { name: "查看结果" }).click();
  await expect(current(p).locator(".chip")).toContainText("腰围");
  await p.route("**/api/**", (route) => route.abort());
  await p.reload();
  await expect(current(p).locator(".row").first()).toBeVisible();
  await expect(current(p).getByText(/正在浏览缓存/)).toBeVisible();
});
test("同企划的多套部件规格并列展示", async ({ page: p }) => {
  await p.goto("/");
  await p.locator(".related-card", { hasText: "mini茶饮" }).first().click();
  await expect(current(p).locator("h3", { hasText: "素体规格" })).toBeVisible();
  await expect(current(p).locator("thead th")).toHaveCount(3);
});
for (const width of [320, 390, 768, 820, 1280])
  test(`首页 ${width}`, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 850 });
    await p.goto("/");
    await expect(p.locator(".categories a")).toHaveCount(4);
    await expect(p.locator(".related-track")).toHaveCount(2);
    await expect(p.locator(".card-brand .thumb")).toHaveCount(10);
    await expect(p.locator(".card-project .thumb")).toHaveCount(10);
    await expect(
      p.locator(".card-brand .thumb :is(img,svg)").first(),
    ).toBeVisible();
    await p
      .locator(".card-brand img[src]")
      .evaluateAll((els) =>
        Promise.all(els.map((e) => (e as HTMLImageElement).decode())),
      );
    await expect(p.locator("main")).toBeVisible();
    expect(
      await p.locator("main").evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0);
    await shot(p, "home" + width);
  });
