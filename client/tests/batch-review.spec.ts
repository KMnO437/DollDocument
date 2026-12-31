import { test, expect } from "@playwright/test";

test("筛选结果跨页审核、冲突反馈和统一驳回", async ({ page }) => {
  const calls: unknown[] = [];
  let rows = Array.from({ length: 21 }, (_, i) => ({
    id: i + 1,
    kind: "brand",
    data: { name: `品牌${i + 1}` },
    status: "pending",
    created_at: "2026-01-01",
    author: "用户 #1",
  }));
  let finishCount!: () => void;
  const countReady = new Promise<void>((resolve) => {
    finishCount = resolve;
  });
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).searchParams.get("page_size") === "1")
      await countReady;
    const req = route.request();
    const { pathname: path } = new URL(req.url());
    if (path.endsWith("/edits/batch/")) {
      const body = req.postDataJSON();
      calls.push(body);
      const results = body.ids.map((id: number) => ({
        id,
        ok: id !== 1 || body.decision === "reject",
        error: "版本冲突",
      }));
      rows = rows.filter(
        (row) =>
          !results.some(
            (r: { id: number; ok: boolean }) => r.ok && r.id === row.id,
          ),
      );
      return route.fulfill({ json: { results } });
    }
    const mocks: Record<string, unknown> = {
      "/api/v1/catalog/": { items: [], metrics: {} },
      "/api/v1/account/login/": {
        user_id: 1,
        name: "审核员",
        staff: true,
        token: "mock",
      },
      "/api/v1/edits/": {
        results: rows.slice(0, 20),
        ids: rows.map((r) => r.id),
        count: rows.length,
        pending_count: rows.length,
      },
    };
    return path in mocks ? route.fulfill({ json: mocks[path] }) : route.abort();
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/work");
  await page.getByLabel("邮箱或用户名").fill("staff");
  await page.getByLabel("密码").fill("mock");
  await button("登录").click();
  const tabs = page.locator(".work-tabs").first();
  await expect(tabs.getByText("审核管理")).toBeVisible();
  const layout = () =>
    tabs.evaluate((el) => {
      const tops = Array.from(el.querySelectorAll("button"), (btn) => {
        const range = document.createRange();
        range.selectNodeContents(btn.firstChild!);
        return range.getBoundingClientRect().top;
      });
      return [
        el.scrollHeight - el.clientHeight,
        Math.max(...tops) - Math.min(...tops),
      ];
    });
  expect(await layout()).toEqual([0, 0]);
  await button("审核管理").click();
  expect(await layout()).toEqual([0, 0]);
  finishCount();
  await expect(tabs.locator("sup")).toHaveText("21");
  expect(await layout()).toEqual([0, 0]);
  await expect(page.locator("select")).toHaveCount(0);
  await expect(button("词条类型")).toHaveCSS(
    "-webkit-tap-highlight-color",
    "rgba(0, 0, 0, 0)",
  );
  for (const [label, option] of [
    ["词条类型", "品牌"],
    ["修改类型", "新增"],
    ["提交时间", "最早优先"],
  ]) {
    await button(label).click();
    await page.getByRole("dialog").getByText(option, { exact: true }).click();
    await expect(button(label)).toHaveText(option);
  }
  await button("多选").click();
  await button("全选本页").click();
  await expect(button("批量通过（20）")).toBeEnabled();
  await button("全选结果").click();
  await button("批量通过（21）").click();
  await page.getByRole("dialog").getByText("取消").click();
  expect(calls).toEqual([]);
  await button("批量通过（21）").click();
  await button("确认通过").click();
  await expect(
    page.getByRole("status").filter({ hasText: "已通过 20 条" }),
  ).toContainText("版本冲突");
  expect(calls).toHaveLength(1);
  await button("多选").click();
  await button("全选本页").click();
  await button("批量驳回（1）").click();
  await expect(button("确认驳回")).toBeDisabled();
  await page.getByLabel("驳回原因").fill("资料重复");
  await button("确认驳回").click();
  await expect(page.getByText("已驳回 1 条")).toBeVisible();
  expect(calls[1]).toEqual({
    ids: [1],
    decision: "reject",
    comment: "资料重复",
  });
});
