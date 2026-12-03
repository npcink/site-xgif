import { expect, test } from "@playwright/test";
import { catalogItems, waitForCatalog } from "./archive-helpers.mjs";

test("phone archives and tag index bring useful content into the first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [route, card] of [["/articles", ".article-card"], ["/images", ".image-card"]]) {
    await page.goto(route);
    await waitForCatalog(page);
    // Allow font reflow while keeping the first card near the middle of the viewport.
    expect((await page.locator(`main ${card}`).first().boundingBox()).y).toBeLessThan(440);
  }
  await page.goto("/tags");
  const first = page.locator(".tag-index a").first();
  expect((await first.boundingBox()).height).toBeLessThan(80);
  await expect(first.locator("span:not(.tag-order)")).toBeVisible();
  await expect(first.locator("span:not(.tag-order)")).toHaveText(/篇文章.*项图片/u);
});

test("the article source selector preserves exact filters and shareable URLs", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/articles");
  await waitForCatalog(page);
  const select = page.getByRole("combobox", { name: "按来源筛选文章" });
  await expect(select).toBeInViewport();
  const source = await select.locator("option").last().getAttribute("value");
  expect(source).toBeTruthy();
  await select.selectOption(source);
  await waitForCatalog(page);
  const articles = await catalogItems(page, "articles");
  const ids = articles.filter(item => item.source === source).map(item => item.id);
  expect(ids.length).toBeGreaterThan(0);
  await expect(page.locator("[data-visible-count]")).toHaveText(String(ids.length));
  const rendered = await page.locator(".article-grid > [data-catalog-id]").evaluateAll(cards => cards.map(card => card.dataset.catalogId));
  expect(rendered).toEqual(ids.slice(0, 12));
  await expect(page).toHaveURL(url => url.searchParams.get("source") === source);
  await page.reload();
  await waitForCatalog(page);
  await expect(select).toHaveValue(source);
  const keyword = source;
  const index = new Map((await catalogItems(page, "articles", true)).map(item => [item.id, item.text]));
  await page.getByRole("textbox", { name: "筛选文章" }).fill(keyword);
  await waitForCatalog(page);
  await expect(page.locator("[data-visible-count]")).toHaveText(String(ids.filter(id => index.get(id).includes(keyword)).length));
  await select.selectOption("");
  await waitForCatalog(page);
  await expect(page).toHaveURL(url => url.searchParams.get("q") === keyword && !url.searchParams.has("source"));
});

test("image archive aligns its heading and first row and keeps the controls accessible", async ({ page }) => {
  for (const width of [1920, 1440, 1200, 900, 600, 530, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/images?q=躺在‘色泽黄亮，外酥内糯’招牌下的橘猫");
    await waitForCatalog(page);

    const layout = await page.evaluate(async () => {
      await document.fonts.ready;
      const box = selector => {
        const rect = document.querySelector(selector).getBoundingClientRect();
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width };
      };
      return {
        heading: box(".image-library-heading h1"),
        grid: box(".image-library-grid"),
        search: box(".inline-search"),
        types: box(".media-filter"),
        buttons: [...document.querySelectorAll(".media-filter button")].map(button => button.getBoundingClientRect().height),
        headerTools: box(".header-tools"),
        mobileNav: box(".mobile-nav"),
        overflow: document.documentElement.scrollWidth - innerWidth,
      };
    });

    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(Math.abs(layout.heading.left - layout.grid.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(layout.search.left - layout.grid.left)).toBeLessThanOrEqual(1);
    expect(layout.headerTools.right).toBeLessThanOrEqual(width + 1);
    expect(layout.mobileNav.right).toBeLessThanOrEqual(width + 1);
    expect(layout.types.right).toBeLessThanOrEqual(layout.grid.right + 1);
    expect(Math.min(layout.search.bottom - layout.search.top, ...layout.buttons)).toBeGreaterThanOrEqual(44);
    expect(layout.grid.top).toBeLessThan(350);
    if (width <= 600) expect(layout.types.top).toBeGreaterThan(layout.search.bottom);
    else expect(layout.types.left).toBeGreaterThan(layout.search.right);
  }
});

for (const width of [320, 390]) {
  test(`archive return link stays out of the reading area at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [path, card] of [["/articles", ".article-card"], ["/images", ".image-card"]]) {
      await page.goto(path);
      await waitForCatalog(page);
      const middle = page.locator(`[data-filter-list] > ${card}`).nth(5);
      await middle.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await expect(middle).toBeInViewport();
      await expect(page.locator("body > .back-to-top")).toHaveCount(0);
      const link = page.getByRole("link", { name: "返回顶部" });
      await expect(link).not.toBeInViewport();
      const [last, footer] = await Promise.all([
        page.locator(`[data-filter-list] > ${card}`).last().boundingBox(),
        page.getByRole("contentinfo").boundingBox(),
      ]);
      const box = await link.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.y).toBeGreaterThan(last.y + last.height);
      expect(box.y + box.height).toBeLessThan(footer.y);
      await link.focus();
      await expect(link).toBeInViewport();
      await link.press("Enter");
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      await expect(page.locator(".site-header .brand")).toBeFocused();
      await expect(page).toHaveURL(url => !url.hash);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("link", { name: "返回顶部" })).toBeHidden();
  });
}

test("the archive return link still works without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 844 }, reducedMotion: "reduce" });
  try {
    const page = await context.newPage();
    await page.goto(new URL("/articles", baseURL).href);
    await page.getByRole("link", { name: "返回顶部" }).click();
    await expect(page).toHaveURL(/#site-top$/u);
    await expect(page.locator(".site-header .brand")).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  } finally { await context.close(); }
});

test("zero-result archives show active conditions and clear only their own filters", async ({ page }) => {
  const term = "xgif-no-match-347b";
  for (const [path, kind, name] of [["/articles", "source", "筛选文章"], ["/images", "media", "筛选图片"]]) {
    await page.goto(`${path}?ref=test`);
    await waitForCatalog(page);
    const total = await page.locator("[data-visible-count]").textContent();
    const input = page.getByRole("textbox", { name });
    const select = page.getByRole("combobox", { name: "按来源筛选文章" });
    const animated = page.getByRole("button", { name: "动图", exact: true });
    const label = kind === "source" ? await select.locator("option").last().textContent() : "动图";
    if (kind === "source") await select.selectOption({ label });
    else await animated.click();
    await input.fill(term);
    await waitForCatalog(page);
    await expect(page.locator("[data-active-filters]")).toHaveText(`当前筛选：关键词「${term}」 · ${kind === "source" ? "来源" : "类型"}「${label}」`);
    const reset = page.getByRole("button", { name: "清除筛选" });
    await reset.press("Enter");
    await waitForCatalog(page);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
    if (kind === "source") await expect(select).toHaveValue("");
    else await expect(page.getByRole("button", { name: "全部", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-visible-count]")).toHaveText(total);
    await expect(page.locator("[data-empty]")).toBeHidden();
    await expect(page).toHaveURL(url => url.search === "?ref=test");
  }
});

test("mobile back-to-top is reachable on pages with less than one screen of scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/rights");
  const button = page.getByRole("button", { name: "返回顶部" });
  await expect(button).toBeHidden();
  const range = await page.evaluate(async () => {
    await document.fonts.ready;
    const maxScroll = document.scrollingElement.scrollHeight - innerHeight;
    window.scrollTo(0, maxScroll);
    return maxScroll;
  });
  expect(range).toBeGreaterThan(120);
  expect(range).toBeLessThan(844);
  await button.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator(".site-header .brand")).toBeFocused();
});
