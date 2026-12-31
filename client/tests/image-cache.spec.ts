import { test, expect, type Page } from "@playwright/test";

async function entries(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("dd.catalog-images");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const read = db
          .transaction("images")
          .objectStore("images")
          .getAllKeys();
        read.onsuccess = () => resolve(read.result.map(String));
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  });
}

test("公开图鉴使用版本缩略图，断网重开与按需清除", async ({ page }) => {
  // The original catalog snapshot only has photos on parts. Reuse one real
  // public reference on the home carousel without changing the database.
  await page.route("**/api/v1/catalog/", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const items: { kind: string; image?: string }[] = data.items;
    items.find((item) => item.kind === "brand")!.image = items.find(
      (item) => item.image,
    )!.image;
    await route.fulfill({ response, json: data });
  });
  await page.goto("/");
  const image = page.locator('.related-card img[src^="blob:"]').first();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  const keys = await entries(page);
  expect(keys.length).toBeGreaterThan(0);
  for (const key of keys) {
    const url = new URL(key);
    expect(url.searchParams.get("v")).toBeTruthy();
    expect(url.searchParams.get("size")).toBe("384");
  }
  await page.unroute("**/api/v1/catalog/");
  const production = await page.locator('script[src^="/assets/"]').count();
  if (production) {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.context().setOffline(true);
  } else {
    await page.route("**/api/**", (route) => route.abort());
  }
  await page.reload();
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
  await page.goto("/settings");
  await page.getByRole("button", { name: /清除图片缓存/ }).click();
  await page.getByRole("button", { name: "确认清除" }).click();
  await expect(page.getByText("已清除图片缓存")).toBeVisible();
  expect(await entries(page)).toEqual([]);
  expect(await page.evaluate(() => !!localStorage.getItem("dd.1.index"))).toBe(
    true,
  );
});

test("图鉴换图使用新版本，禁止持久化 no-store 响应", async ({ page }) => {
  let revision = "one";
  await page.route("**/api/v1/catalog/", async (route) => {
    await route.fulfill({
      json: {
        metrics: {},
        items: [
          {
            key: "brand/1",
            kind: "brand",
            name: "测试品牌",
            parents: [],
            fields: {},
            sources: {},
            image: `/api/v1/images/brand/1/?v=${revision}`,
          },
        ],
      },
    });
  });
  const requests: string[] = [];
  await page.route("**/api/v1/images/**", async (route) => {
    const version = new URL(route.request().url()).searchParams.get("v")!;
    requests.push(version);
    await route.fulfill({
      contentType: "image/webp",
      headers: {
        "Cache-Control":
          version === "two"
            ? "private, no-store"
            : "public, max-age=604800, immutable",
      },
      body: Buffer.from(
        "UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoKAAoAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=",
        "base64",
      ),
    });
  });
  await page.goto("/");
  await expect(page.locator('img[src^="blob:"]').first()).toBeVisible();
  revision = "two";
  await page.reload();
  await expect.poll(() => requests).toContain("two");
  await expect(page.locator('img[src*="v=two"]').first()).toBeVisible();
  const keys = await entries(page);
  expect(keys).toHaveLength(1);
  expect(keys[0]).toContain("v=one");
});
