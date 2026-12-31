import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.skip(process.env.WIKI_TEST_DISPOSABLE !== "1", "仅对隔离库写入");
test("个人资料可预览、保存、重新登录和移除头像", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/me");
  const dialog = page.getByRole("dialog");
  const home = page.locator(".profile-home");
  const email = randomUUID() + "@example.org";
  const password = "Test!" + randomUUID();
  async function login(register: boolean) {
    await home.getByText("登录 / 注册").click();
    if (register) await dialog.getByText("用邮箱注册").click();
    await dialog.getByLabel("邮箱").fill(email);
    await dialog.getByLabel("密码").fill(password);
    await dialog
      .getByRole("button", {
        name: register ? "注册并登录" : "登录",
        exact: true,
      })
      .click();
    await expect(dialog).toHaveCount(0);
  }
  await login(true);
  await expect(home.getByText(email)).toHaveCount(0);
  await expect(home.locator(".account-links a")).toHaveText([
    "我的收藏",
    "最近浏览",
    "资料维护",
    "我的贡献",
    "设置",
  ]);
  await home.getByText("编辑资料").click();
  await dialog.getByLabel("昵称").fill("星星");
  await dialog.getByLabel("简介").fill("喜欢收藏小人偶");
  await dialog.getByLabel("选择头像").setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: await dialog.getByRole("heading").screenshot(),
  });
  await expect(dialog.getByAltText("头像")).toBeVisible();
  await dialog.getByText("保存资料").click();
  await expect(home.getByText("星星")).toBeVisible();
  await home.getByRole("link", { name: "查看公开资料" }).click();
  const profile = page.locator(".public-profile");
  await expect(profile.getByText("星星")).toBeVisible();
  await expect(profile.getByText("公开仓库")).toHaveCount(0);
  const publicUrl = page.url();
  await profile.getByText("编辑记录").click();
  await expect(profile.getByText("还没有通过审核的编辑")).toBeVisible();
  await page.getByRole("button", { name: "返回" }).click();
  await home.getByText("设置").click();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByText("仓库可见性").click();
  await dialog.getByText("开启公开").click();
  await expect(page.getByText("部分公开")).toBeVisible();
  await page.getByText("退出登录").click();
  const guest = await page.context().newPage();
  await guest.goto(publicUrl);
  await expect(guest.getByText("星星")).toBeVisible();
  await guest.getByText("公开仓库").click();
  await expect(guest.getByText("还没有公开记录")).toBeVisible();
  await guest.close();
  await login(false);
  await expect(home.getByText("喜欢收藏小人偶")).toBeVisible();
  await expect(home.getByAltText("头像")).toHaveJSProperty("complete", true);
  expect(
    await home
      .getByAltText("头像")
      .evaluate((el: HTMLImageElement) => el.naturalWidth),
  ).toBeGreaterThan(0);
  expect(await home.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await home.getByText("编辑资料").click();
  await dialog.getByText("移除头像").click();
  await dialog.getByText("保存资料").click();
  await expect(home.getByAltText("头像")).toHaveCount(0);
  await home.getByText("设置").click();
  await page.getByText("修改密码").click();
  await dialog.getByLabel("当前密码").fill(password);
  const nextPassword = "Test!" + randomUUID();
  await dialog.getByLabel("新密码", { exact: true }).fill(nextPassword);
  await dialog.getByLabel("确认新密码").fill(nextPassword);
  await dialog.getByText("确认修改").click();
  await expect(home.getByText("登录 / 注册")).toBeVisible();
});
