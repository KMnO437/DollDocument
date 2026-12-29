import { expect, test } from "@playwright/test";

for (const width of [390, 1280]) {
  test(`弹层进出时保留背景 ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/me");
    const trigger = page.getByRole("button", { name: "登录 / 注册" });
    await expect(trigger).toBeVisible();
    const app = page.locator("ion-app");
    const before = await app.boundingBox();
    await page.evaluate(() => {
      document.addEventListener("animationstart", (event) => {
        if ((event.target as Element).matches(".sheet, .overlay"))
          document.body.classList.add(event.animationName);
      });
    });
    await trigger.click();
    await expect(page.locator("body.panel-in.backdrop-in")).toHaveCount(1);
    expect(await app.boundingBox()).toEqual(before);
    await page.getByRole("button", { name: "关闭", exact: true }).click();
    await expect(page.locator("body.panel-out.backdrop-out")).toHaveCount(1);
    await expect(page.locator(".sheet, .overlay")).toHaveCount(0);
    expect(await app.boundingBox()).toEqual(before);
  });
}
