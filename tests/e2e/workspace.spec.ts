import { expect, test } from "@playwright/test";

const setupToken = "teamshelf-e2e-setup-token-2026-only-for-isolated-tests";

test("workspace journey: personal shelf, plans, cross-space search, templates and outline", async ({
  page,
}) => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const teamName = `Workspace E2E ${suffix}`;
  const email = `workspace-${suffix}@example.test`;
  const password = "Workspace-E2E-Password-2026!";
  const setup = await page.request.post("/api/setup", {
    headers: { "X-Requested-With": "TeamShelf" },
    data: { token: setupToken, name: "Workspace Tester", email, password, teamName },
  });
  expect(setup.status()).toBe(201);
  const { user, teams } = await setup.json();
  const teamId = teams[0].id as string;

  const createSpace = async (name: string) => {
    const response = await page.request.post(`/api/teams/${teamId}/spaces`, {
      headers: { "X-Requested-With": "TeamShelf" },
      data: { name, description: "Workspace regression fixture", visibility: "team" },
    });
    expect(response.status()).toBe(201);
    return (await response.json()).space as { id: string; name: string };
  };
  const firstSpace = await createSpace(`Workspace Alpha ${suffix}`);
  const secondSpace = await createSpace(`Workspace Beta ${suffix}`);

  const createDocument = async (spaceId: string, title: string, body: string) => {
    const response = await page.request.post(`/api/spaces/${spaceId}/documents`, {
      headers: { "X-Requested-With": "TeamShelf" },
      data: { title, body },
    });
    expect(response.status()).toBe(201);
    return (await response.json()).document as { id: string };
  };
  const planTitle = `Plan document ${suffix}`;
  const planDocument = await createDocument(
    firstSpace.id,
    planTitle,
    "# Plan overview\n\nWorkspace plan content.",
  );
  const staleTitle = `Retired note ${suffix}`;
  const retired = await createDocument(firstSpace.id, staleTitle, "Retired");
  const unassigned = await page.request.patch(`/api/documents/${retired.id}/workflow`, {
    headers: { "X-Requested-With": "TeamShelf" },
    data: {
      responsibleUserId: null,
      reviewAt: new Date(Date.now() - 86_400_000).toISOString(),
      dueAt: null,
      metadataVersion: 0,
    },
  });
  expect(unassigned.status()).toBe(200);
  const otherTitle = `Cross-space body hit ${suffix}`;
  const bodyNeedle = `lower-body-needle-${suffix}`;
  const longBody = `${"Background details for cross-space search. ".repeat(24)}\n\n${bodyNeedle}\n\nThis phrase is deliberately deep in the document body.`;
  const otherDocument = await createDocument(secondSpace.id, otherTitle, longBody);

  const planResponse = await page.request.patch(`/api/documents/${planDocument.id}/workflow`, {
    headers: { "X-Requested-With": "TeamShelf" },
    data: {
      responsibleUserId: user.id,
      reviewAt: new Date(Date.now() + 86_400_000).toISOString(),
      dueAt: new Date(Date.now() + 172_800_000).toISOString(),
      metadataVersion: 0,
    },
  });
  expect(planResponse.status()).toBe(200);

  await page.goto(`/?team=${teamId}&space=${firstSpace.id}`);
  await expect(page.locator(".doc-nav-title h1")).toHaveText(firstSpace.name);
  await expect(page.locator(".document-link").filter({ hasText: planTitle })).toBeVisible();

  await page.getByRole("button", { name: `收藏文档“${planTitle}”` }).click();
  await expect(page.getByRole("button", { name: `取消收藏“${planTitle}”` })).toBeVisible();
  await page.getByRole("button", { name: "复核与到期" }).click();
  const planRow = page.locator(".document-row").filter({ hasText: planTitle });
  await expect(planRow).toBeVisible();
  const retiredRow = page.locator(".document-row").filter({ hasText: staleTitle });
  await expect(retiredRow).toContainText("待复核");
  await page.getByLabel("我负责的").check();
  await expect(retiredRow).toHaveCount(0);
  await expect(planRow).toBeVisible();
  await planRow.locator(".document-link").click();
  await expect(page.locator(".published-title")).toHaveText(planTitle);
  await expect(page.getByRole("button", { name: "收起负责人与复核计划" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "负责人、复核与到期" })).toBeVisible();

  await page.getByRole("button", { name: "返回知识库" }).click();
  await page.reload();
  await expect(page.locator(".doc-nav-title h1")).toHaveText(firstSpace.name);
  await page.getByRole("button", { name: "我的收藏" }).click();
  await expect(page.locator(".document-row").filter({ hasText: planTitle })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "最近浏览" }).click();
  await expect(page.locator(".document-row").filter({ hasText: planTitle })).toBeVisible();

  await page.getByRole("button", { name: "文档目录" }).click();
  await page.locator(".document-link").filter({ hasText: planTitle }).click();
  await expect(page.locator(".published-title")).toHaveText(planTitle);
  await page.getByRole("button", { name: "编辑文档" }).click();
  await page.getByLabel("文档标题").fill(`${planTitle} dirty`);
  const originalUrl = page.url();

  await page.keyboard.press("Control+k");
  const search = page.getByLabel("搜索团队文档");
  await search.fill(staleTitle);
  const staleHit = page.locator(".ts-search-hit").filter({ hasText: staleTitle });
  await expect(staleHit).toBeVisible();
  const deletion = await page.request.delete(`/api/documents/${retired.id}`, {
    headers: { "X-Requested-With": "TeamShelf" },
  });
  expect(deletion.ok()).toBe(true);
  page.once("dialog", (dialog) => dialog.accept());
  await staleHit.click();
  await expect(page.getByText("目标文档已删除或无权访问，请重新搜索。")).toBeVisible();
  await expect(page.getByLabel("文档标题")).toHaveValue(`${planTitle} dirty`);
  await expect(page).toHaveURL(originalUrl);
  await expect
    .poll(() =>
      page.evaluate((key) => sessionStorage.getItem(key), `teamshelf:draft:${user.id}:${planDocument.id}`),
    )
    .toContain(`${planTitle} dirty`);

  await page.keyboard.press("Control+k");
  await search.fill(bodyNeedle);
  const crossSpaceHit = page.locator(".ts-search-hit").filter({ hasText: otherTitle });
  await expect(crossSpaceHit).toBeVisible();
  await page.locator(".ts-search-scope").click();
  await expect(page.getByText("没有找到匹配的文档")).toBeVisible();
  await page.locator(".ts-search-scope").click();
  await expect(crossSpaceHit).toBeVisible();
  expect(await crossSpaceHit.innerText()).toContain(bodyNeedle);
  page.once("dialog", (dialog) => dialog.dismiss());
  await crossSpaceHit.click();
  await expect(page).toHaveURL(originalUrl);
  await expect(page.getByLabel("文档标题")).toHaveValue(`${planTitle} dirty`);

  await page.keyboard.press("Control+k");
  const reopenedSearch = page.getByLabel("搜索团队文档");
  await reopenedSearch.fill(bodyNeedle);
  await expect(crossSpaceHit).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await reopenedSearch.press("ArrowDown");
  await reopenedSearch.press("Enter");
  await expect.poll(() => new URL(page.url()).searchParams.get("space")).toBe(secondSpace.id);
  await expect.poll(() => new URL(page.url()).searchParams.get("doc")).toBe(otherDocument.id);
  await expect(page.locator(".doc-nav-title h1")).toHaveText(secondSpace.name);
  await expect(page.locator(".published-title")).toHaveText(otherTitle);

  await page.getByRole("button", { name: "返回知识库" }).click();
  await expect(page.locator(".doc-nav-title h1")).toHaveText(secondSpace.name);
  await page.getByRole("button", { name: "新建文档" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("文档标题").fill(`Template outline ${suffix}`);
  await dialog.getByRole("button", { name: "会议纪要" }).click();
  await expect(dialog.getByLabel("Markdown 正文")).toHaveValue(/## 会议结论/);
  await dialog.getByRole("button", { name: "创建文档" }).click();
  await expect(page.getByLabel("文档标题")).toHaveValue(`Template outline ${suffix}`);
  await page.getByRole("button", { name: "返回查看" }).click();
  const outline = page.getByRole("navigation", { name: "文档大纲" });
  await expect(outline.getByRole("button", { name: "讨论记录" })).toBeVisible();
  await outline.getByRole("button", { name: "讨论记录" }).click();
  await expect(page.locator(".reading-content h2").filter({ hasText: "讨论记录" })).toBeVisible();

  await page.getByRole("button", { name: "返回知识库" }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await expect(page.locator(".doc-nav-title h1")).toBeVisible();
});
