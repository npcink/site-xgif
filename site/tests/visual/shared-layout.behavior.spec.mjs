import { expect, test } from "@playwright/test";
import { catalogItems, waitForCatalog } from "./archive-helpers.mjs";

test("the homepage shows real content and usable type controls above the fold", async ({ page }) => {
  await page.goto("/");
  for (const width of [320, 390, 519, 520, 553, 901, 1440]) {
    await page.setViewportSize({ width, height: 672 });
    const layout = await page.locator(".home-discovery").evaluate(async (area) => {
      await document.fonts.ready;
      const bar = area.querySelector(".home-feed-heading").getBoundingClientRect();
      const tabs = area.querySelector(".view-tabs").getBoundingClientRect();
      const first = area.querySelector(".home-feed-item").getBoundingClientRect();
      const firstArticle = area.querySelector('[data-home-section="articles"]').getBoundingClientRect();
      return {
        tabsFit: tabs.width > 0 && tabs.left >= bar.left && tabs.right <= bar.right + 1,
        cardsFollowControls: first.top >= tabs.bottom && first.top < innerHeight / 2,
        cardsShareRow: Math.abs(first.top - firstArticle.top) <= 1 && firstArticle.left > first.left,
        pageFits: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    expect(layout, `homepage at ${width}px`).toEqual({ tabsFit: true, cardsFollowControls: true, cardsShareRow: width >= 520, pageFits: true });
  }
});

test("search shows each count once and fits real results in the narrow first screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 672 });
  const requests = [];
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/catalog/")) requests.push(request.url()); });
  await page.goto("/search?articlesPage=2&imagesPage=2");
  await waitForCatalog(page);
  const articles = page.locator('[data-search-group][data-catalog-kind="articles"]');
  const images = page.locator('[data-search-group][data-catalog-kind="images"]');
  await expect(page.getByRole("heading", { name: "搜索", exact: true, level: 1 })).toBeVisible();
  const browse = page.getByRole("navigation", { name: "浏览内容" });
  const input = page.getByRole("textbox", { name: "搜索内容" });
  const empty = page.locator("[data-empty]");
  await expect(page).toHaveURL(/\/search$/);
  await expect(browse.getByRole("link", { name: "浏览文章" })).toBeInViewport();
  await expect(browse.getByRole("link", { name: "浏览图片" })).toHaveAttribute("href", "/images");
  await expect(articles).toBeHidden();
  await expect(images).toBeHidden();
  await expect(empty).toBeHidden();
  await input.fill("   ");
  expect(requests).toEqual([]);
  await input.fill("京东旗舰店金盘");
  await expect(articles.locator("[data-group-count]")).toHaveText("1");
  await expect(articles.locator(".article-card").first()).toBeInViewport({ ratio: 0.5 });
  await expect(images).toBeHidden();
  await expect(browse).toBeHidden();
  await input.fill("不存在的版式验收词");
  await expect(empty).toBeVisible();
  await expect(input).toHaveValue("不存在的版式验收词");
  await expect(articles).toBeHidden();
  const beforeClear = requests.length;
  await page.getByRole("button", { name: "清空搜索" }).click();
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(browse).toBeVisible();
  await expect(empty).toBeHidden();
  await expect(page.locator("main [data-search-item]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/search$/);
  expect(requests).toHaveLength(beforeClear);
});

test("empty and populated collections show useful content before the fold", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 672 });
  await page.goto("/favorites");
  const empty = page.locator("[data-favorites-empty]");
  await expect(empty).toBeVisible();
  await expect(empty.getByRole("link", { name: "去逛文章" })).toBeInViewport({ ratio: 1 });
  const importBackup = page.getByRole("button", { name: "导入备份" });
  await expect(importBackup).toBeVisible();
  await expect(page.getByRole("button", { name: "导出 JSON" })).toBeHidden();
  await expect(page.getByRole("button", { name: "覆盖导入" })).toBeHidden();
  const item = await page.evaluate(() => JSON.parse(document.querySelector("[data-favorites-catalog]").textContent)[0]);
  const now = new Date().toISOString();
  const chooser = page.waitForEvent("filechooser");
  await importBackup.click();
  await (await chooser).setFiles({ name: "favorites.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({
    format: "xgif-favorites", version: 1, updatedAt: now, items: [{ ...item, savedAt: now }],
  })) });
  await expect(page.getByRole("button", { name: "导出 JSON" })).toBeVisible();
  await expect(page.getByRole("button", { name: "覆盖导入" })).toBeVisible();
  await expect(page.locator(".favorite-row").first()).toBeInViewport({ ratio: 1 });
  await expect(empty).toBeHidden();
});

test("standalone article keeps the heading and first paragraph in a compact reading flow", async ({ page }, testInfo) => {
  const titleText = "满纸荒唐言02：破产低谷与重新站起";
  await page.goto("/20260126-fox0");
  const detail = page.locator("main .article-detail");
  const title = detail.getByRole("heading", { level: 1 });
  await expect(title).toHaveText(titleText);
  await expect(detail.locator(".back-link")).toHaveCount(0);
  await expect(detail.locator(".detail-grid")).toHaveCSS("border-top-width", "0px");
  await expect(detail.locator(".prose > p").first()).toHaveText(titleText);
  await expect(detail.getByRole("link", { name: "访问来源站" })).toHaveAttribute("href", "https://bbs.hupu.com/637060258.html");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 720 });
    const layout = await detail.evaluate(async article => {
      await document.fonts.ready;
      const box = (selector, root = article) => root.querySelector(selector).getBoundingClientRect();
      const heading = box("h1");
      const meta = box(".detail-meta");
      const actions = box(".article-detail-actions");
      const firstParagraph = box(".prose > p");
      const reading = box(".article-reading");
      return {
        topGap: meta.top - box(".site-header", document).bottom,
        titleGap: heading.top - meta.bottom,
        bodyGap: firstParagraph.top - actions.bottom,
        centered: Math.abs(reading.left - (innerWidth - reading.right)) <= 1,
        paragraphsAlignLeft: getComputedStyle(article.querySelector(".prose")).textAlign === "start" ||
          getComputedStyle(article.querySelector(".prose")).textAlign === "left",
        textFits: document.documentElement.scrollWidth <= innerWidth,
        clauseTops: [...article.querySelectorAll("h1 > span")].map(clause => clause.getBoundingClientRect().top),
      };
    });
    expect(layout.topGap).toBeLessThanOrEqual(32);
    expect(layout.titleGap).toBeLessThanOrEqual(12);
    expect(layout.bodyGap).toBeLessThanOrEqual(28);
    expect(layout.centered && layout.paragraphsAlignLeft && layout.textFits).toBe(true);
    await expect(detail.locator(".detail-summary")).toHaveCSS("font-size", "15px");
    const [first, second] = layout.clauseTops;
    if (width >= 768) expect(second).toBe(first);
    else expect(second).toBeGreaterThan(first);
    if (width === (testInfo.project.name === "desktop" ? 1440 : 390)) {
      await page.screenshot({ path: testInfo.outputPath("standalone-article-header.png"), animations: "disabled" });
    }
  }
  await page.locator(".mobile-nav summary").click();
  await page.getByRole("navigation", { name: "移动端主导航" }).getByRole("link", { name: "文章", exact: true }).click();
  await expect(page).toHaveURL(/\/articles$/u);
});

test("article favorite and source actions stay lightweight and usable in both reading surfaces", async ({ page }, testInfo) => {
  const id = "20260824-ynqx";
  const title = "广场上的一场华尔兹演出";
  const width = testInfo.project.name === "mobile" ? 320 : 768;
  await page.setViewportSize({ width, height: 800 });

  async function checkActions(article) {
    const favorite = article.locator("[data-favorite-toggle]");
    const source = article.getByRole("link", { name: "访问来源站" });
    await expect(source).toHaveAttribute("href", "https://jandan.net/t/6199339");
    await expect(source).toHaveAttribute("target", "_blank");
    await expect(favorite).toHaveAccessibleName("收藏");
    for (const action of [favorite, source]) {
      await expect(action).toBeVisible();
      await expect(action).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      await expect(action).toHaveCSS("border-top-width", "0px");
      await expect(action).toHaveCSS("min-height", "44px");
      expect((await action.boundingBox()).height).toBeGreaterThanOrEqual(43.5);
    }
    const sourceBefore = await source.boundingBox();
    expect(sourceBefore.y).toBeCloseTo((await favorite.boundingBox()).y, 0);
    expect(sourceBefore.x + sourceBefore.width).toBeLessThanOrEqual(width);
    await favorite.focus();
    await page.keyboard.press("Tab");
    await expect(source).toBeFocused();
    await expect(source).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Shift+Tab");
    await expect(favorite).toBeFocused();
    await expect(favorite).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Space");
    await expect(favorite).toHaveAccessibleName("已收藏");
    await expect(favorite).toHaveAttribute("aria-pressed", "true");
    await expect(favorite).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    expect((await source.boundingBox()).x).toBeCloseTo(sourceBefore.x, 0);
    await page.keyboard.press("Space");
    await expect(favorite).toHaveAttribute("aria-pressed", "false");
  }

  await page.goto(`/${id}`);
  await checkActions(page.locator("main .article-detail"));
  await page.goto("/articles");
  await page.locator("[data-filter-input]").fill(title);
  await page.locator(`main .article-card h2 a[href="/${id}"]`).click();
  await checkActions(page.getByRole("dialog").locator(".article-detail"));
});

test("desktop article back-to-top scrolls the current reading surface and restores focus", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "narrow screens use separate in-flow controls");
  const id = "20260126-fox0";
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/${id}`);
  const pageButton = page.locator("body > .back-to-top");
  await expect(pageButton).toBeHidden();
  await page.mouse.wheel(0, 700);
  await expect(pageButton).toBeInViewport({ ratio: 1 });
  await pageButton.press("Enter");
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator(".site-header .brand")).toBeFocused();
  await expect(pageButton).toBeHidden();

  await page.goto("/articles");
  const article = (await catalogItems(page, "articles")).find(item => item.id === id);
  await page.locator("[data-filter-input]").fill(article.title);
  const card = page.locator(`main .article-card h2 a[href="/${id}"]`);
  await card.click();
  const dialog = page.getByRole("dialog");
  const shell = dialog.locator("[data-detail-shell]");
  const dialogButton = dialog.getByRole("button", { name: "返回顶部" });
  await expect(dialog).toHaveAttribute("aria-busy", "false");
  await expect(dialogButton).toBeHidden();
  await shell.evaluate(element => element.scrollTo(0, 700));
  await expect(dialogButton).toBeInViewport({ ratio: 1 });
  await expect(pageButton).toBeHidden();
  const baseScroll = await page.evaluate(() => scrollY);
  await dialogButton.press("Enter");
  await expect.poll(() => shell.evaluate(element => element.scrollTop)).toBe(0);
  await expect(dialog.getByRole("heading", { level: 1 })).toBeFocused();
  await expect(dialogButton).toBeHidden();
  expect(await page.evaluate(() => scrollY)).toBe(baseScroll);
  await dialog.getByRole("button", { name: "关闭详情" }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toBeFocused();
});

test("narrow article dialog returns to its own top without covering recommendations or moving the page", async ({ page }) => {
  const id = "20260126-fox0";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/articles");
  const article = (await catalogItems(page, "articles")).find(item => item.id === id);
  await page.locator("[data-filter-input]").fill(article.title);
  const card = page.locator(`main .article-card h2 a[href="/${id}"]`);
  await card.click();
  const dialog = page.getByRole("dialog");
  const shell = dialog.locator("[data-detail-shell]");
  const control = shell.getByRole("button", { name: "返回顶部" });
  await expect(dialog).toHaveAttribute("aria-busy", "false");
  await shell.evaluate(element => element.scrollTo({ top: 700, behavior: "instant" }));
  await expect(dialog.locator("[data-detail-top]")).toBeHidden();
  await expect(control).not.toBeInViewport();

  const baseScroll = await page.evaluate(() => scrollY);
  await control.scrollIntoViewIfNeeded();
  await expect(control).toBeInViewport({ ratio: 1 });
  expect(await control.evaluate(element => {
    const content = element.closest("[data-detail-shell]").querySelector("[data-detail-content]");
    return element.getBoundingClientRect().top >= content.getBoundingClientRect().bottom;
  })).toBe(true);
  await control.press("Enter");
  await expect.poll(() => shell.evaluate(element => element.scrollTop)).toBe(0);
  await expect(dialog.getByRole("heading", { level: 1 })).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(baseScroll);
  await dialog.getByRole("button", { name: "关闭详情" }).click();
  await expect(card).toBeFocused();
});

test("the narrow article dialog aligns the heading and summary with the reading area", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 672 });
  await page.goto("/articles");
  await waitForCatalog(page);
  const id = "20260124-ua7e";
  const article = (await catalogItems(page, "articles")).find(item => item.id === id);
  await page.locator("[data-filter-input]").fill(article.title);
  await page.locator(`main .article-card h2 a[href="/${id}"]`).click();
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toHaveAttribute("aria-busy", "false");
  const summary = await dialog.locator(".detail-summary").boundingBox();
  const readingArea = await dialog.locator(".detail-grid").boundingBox();
  expect(Math.abs(summary.x - readingArea.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(summary.x + summary.width - readingArea.x - readingArea.width)).toBeLessThanOrEqual(1);
  const close = dialog.getByRole("button", { name: "关闭详情" });
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(dialog).toHaveCount(0);
});

test("decorated archive text stays in its gutters and clear of the decoration", async ({ page }) => {
  for (const width of [320, 390, 600, 601, 820, 821, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    for (const path of ["/articles", "/tags"]) {
      await page.goto(path);
      const { inset, edge, right, left } = await page.locator(".archive-hero").evaluate(async (hero) => {
        await document.fonts.ready;
        const style = getComputedStyle(hero);
        const decoration = getComputedStyle(hero, "::after");
        const bounds = hero.getBoundingClientRect();
        const rects = [...hero.children].flatMap((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          return [...range.getClientRects()];
        });
        const decorationEdge = bounds.right - parseFloat(decoration.right) - parseFloat(decoration.width);
        return {
          left: Math.min(...rects.map((rect) => rect.left)),
          right: Math.max(...rects.map((rect) => rect.right)),
          inset: bounds.left + parseFloat(style.paddingLeft),
          edge: decoration.content === "none" ? bounds.right - parseFloat(style.paddingRight) : decorationEdge,
        };
      });
      expect(left, `${path} at ${width}px`).toBeGreaterThanOrEqual(inset - 1);
      expect(right, `${path} at ${width}px`).toBeLessThanOrEqual(edge + 1);
    }
  }
});

test("page headings fit on one line when there is room", async ({ page }) => {
  for (const [path, selector] of [
    ["/", ".home-feed-heading h1"], ["/", ".tag-intro h2"], ["/articles", "h1"],
    ["/images", ".image-library-heading h1"], ["/tags", "h1"], ["/about", "h1"], ["/rights", "h1"], ["/privacy", "h1"],
  ]) {
    await page.goto(path);
    for (const width of [320, 390, 600, 601, 820, 821, 900, 901, 1440, 1920]) {
      await page.setViewportSize({ width, height: 850 });
      const layout = await page.locator(selector).evaluate(async (heading) => {
        await document.fonts.ready;
        const style = getComputedStyle(heading);
        const range = document.createRange();
        range.selectNodeContents(heading);
        const rects = [...range.getClientRects()];
        const wrap = heading.clientHeight > parseFloat(style.lineHeight) + 1;
        const available = heading.getBoundingClientRect();
        const probe = heading.cloneNode(true);
        Object.assign(probe.style, { position: "absolute", visibility: "hidden", width: "max-content", maxWidth: "none", whiteSpace: "nowrap" });
        heading.after(probe);
        const singleLineWidth = probe.getBoundingClientRect().width;
        probe.remove();
        return { wrap, singleLineWidth, available: available.width,
          outside: rects.some(rect => rect.left < available.left - 1 || rect.right > available.right + 1) };
      });
      const label = `${path} ${selector} at ${width}px`;
      expect(layout.outside, label).toBe(false);
      if (layout.singleLineWidth <= layout.available + 1) expect(layout.wrap, label).toBe(false);
    }
  }
});

test("tag titles and results share the same left edge", async ({ page }) => {
  for (const width of [320, 600, 601, 900, 901, 1440, 1920]) {
    await page.setViewportSize({ width, height: 850 });
    for (const tag of ["社会观察", "AI"]) {
      await page.goto(`/tags/${encodeURIComponent(tag)}`);
      const heading = page.locator(".tag-detail-hero h1");
      const results = page.locator(".tag-results [data-list-scope]").first();
      expect(Math.abs((await heading.boundingBox()).x - (await results.boundingBox()).x)).toBeLessThanOrEqual(1);
      const line = await heading.evaluate(async (element) => {
        await document.fonts.ready;
        const range = document.createRange();
        range.selectNodeContents(element);
        return { width: range.getBoundingClientRect().width, height: element.clientHeight, lineHeight: parseFloat(getComputedStyle(element).lineHeight), available: element.clientWidth };
      });
      expect(line.width).toBeLessThanOrEqual(line.available + 1);
      expect(line.height).toBeLessThanOrEqual(line.lineHeight + 1);
    }
  }
});

test("footer navigation fits and the archive return link stays above it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/images");
  const footer = page.getByRole("contentinfo");
  const link = page.getByRole("link", { name: "返回顶部" });
  await expect(footer.getByRole("list", { name: "实用功能" }).getByRole("link")).toHaveCount(1);
  await expect(footer.getByRole("list", { name: "站点信息" }).getByRole("link")).toHaveCount(4);
  await expect(footer.getByRole("link", { name: "文章" })).toHaveCount(0);
  await expect(footer.getByRole("link", { name: "图片" })).toHaveCount(0);
  await expect(footer.getByRole("link", { name: "标签" })).toHaveCount(0);
  for (const width of [320, 390, 520, 521, 600, 750, 900, 901, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const { overlap, outside } = await footer.evaluate(async (footer) => {
      await document.fonts.ready;
      window.scrollTo(0, document.documentElement.scrollHeight);
      const identity = footer.querySelector(".footer-identity").getBoundingClientRect();
      const links = [...footer.querySelectorAll(".footer-links a")].map((a) => a.getBoundingClientRect());
      return {
        overlap: links.some((link) => link.left < identity.right && link.right > identity.left
          && link.top < identity.bottom && link.bottom > identity.top),
        outside: links.some((link) => link.left < -1 || link.right > innerWidth + 1),
      };
    });
    expect(overlap, `footer at ${width}px`).toBe(false);
    expect(outside, `footer at ${width}px`).toBe(false);
    if (width <= 900) {
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport({ ratio: 1 });
      await expect.poll(async () => {
        const item = await link.boundingBox();
        const end = await footer.boundingBox();
        return end.y - item.y - item.height;
      }, { message: `back-to-top clearance at ${width}px` }).toBeGreaterThanOrEqual(7);
    } else {
      await expect(link).toBeHidden();
    }
  }
});

test("the about page links directly to the corrections policy", async ({ page }) => {
  await page.goto("/about");
  const link = page.getByRole("main").getByRole("link", { name: "版权与更正" });
  await expect(link).toHaveAttribute("href", "/rights");
  await link.click();
  await expect(page).toHaveURL(/\/rights\/?$/u);
});

test("open mobile menu and a three-digit favorites count leave room for the icons", async ({ page }) => {
  await page.addInitScript(() => {
    const savedAt = "2026-11-18T00:00:00Z";
    localStorage.setItem("xgif:favorites:v1", JSON.stringify({
      format: "xgif-favorites", version: 1, updatedAt: savedAt,
      items: Array.from({ length: 120 }, (_, index) => ({
        contentId: `20261118-${index.toString(36).padStart(4, "0")}`,
        kind: "image", title: "浏览器收藏夹检查", savedAt,
      })),
    }));
  });
  await page.goto("/rights");
  const header = page.locator(".site-header");
  const menu = page.locator(".mobile-nav summary");
  const panel = page.getByRole("navigation", { name: "移动端主导航" });
  const badge = page.locator(".header-favorites [data-favorites-count]");
  await expect(badge).toHaveText("120");
  for (const width of [320, 390, 600, 601, 900, 901]) {
    await page.setViewportSize({ width, height: 850 });
    const heart = await page.locator(".header-favorites svg").boundingBox();
    const search = await page.locator(".header-search svg").boundingBox();
    const count = await badge.boundingBox();
    expect(heart.width).toBe(24);
    expect(search.width).toBe(24);
    expect(count.x + count.width <= heart.x || count.x >= heart.x + heart.width).toBe(true);
    expect(count.x + count.width).toBeLessThan(search.x);
    if (width <= 900) {
      await menu.click();
      await expect(menu.locator('[data-icon="close"]')).toBeVisible();
      const box = await panel.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(16);
      expect(width - box.x - box.width).toBeGreaterThanOrEqual(16);
      await expect(panel.getByRole("link")).toHaveText(["文章", "图片 / GIF", "标签"]);
      await expect(header.locator('a[href="/favorites"]:visible')).toHaveCount(1);
      await expect(header.getByRole("link", { name: "搜一搜", exact: true })).toHaveCount(1);
      await menu.click();
    } else {
      await expect(menu).toBeHidden();
    }
  }
});

test("activating the header search leaves the input ready to type", async ({ page, hasTouch }) => {
  const search = page.getByRole("link", { name: "搜一搜", exact: true });
  const input = page.getByRole("textbox", { name: "搜索内容" });

  await page.goto("/search");
  await expect(input).toBeVisible();
  await expect(input).not.toBeFocused();
  await search.click();
  await expect(input).toBeFocused();

  await page.goto("/images");
  if (hasTouch) await search.tap();
  else await search.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toBeInViewport();
  await page.keyboard.type("AI");
  await expect(input).toHaveValue("AI");
});

test("search prompts fit and clearing restores the empty field", async ({ page }) => {
  for (const width of [320, 390, 601]) {
    await page.setViewportSize({ width, height: 850 });
    for (const [path, selector] of [["/articles", ".inline-search"], ["/images", ".inline-search"], ["/search", ".search-page-input"]]) {
      await page.goto(path);
      const field = page.locator(selector);
      const input = field.locator("input");
      const clear = field.locator("[data-clear]");
      const available = await input.evaluate(async (element) => {
        await document.fonts.ready;
        const style = getComputedStyle(element);
        const context = document.createElement("canvas").getContext("2d");
        context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        return element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
          - context.measureText(element.placeholder).width;
      });
      expect(available, `${path} at ${width}px`).toBeGreaterThanOrEqual(0);
      if (path === "/search") {
        const titleHeight = await page.locator(".search-page h1").evaluate((title) =>
          title.clientHeight - parseFloat(getComputedStyle(title).lineHeight));
        expect(titleHeight).toBeLessThanOrEqual(1);
        await expect(clear).toBeHidden();
        await input.fill("社会观察");
        await input.press("Tab");
        await expect(clear).toBeFocused();
        await clear.press("Enter");
        await expect(input).toHaveValue("");
        await expect(input).toBeFocused();
        await expect(clear).toBeHidden();
      }
    }
  }
});

test("full archive pagination fits wherever numeric shortcuts are shown", async ({ page }) => {
  for (const [path, current, width] of [["/articles?page=7", "7", 601], ["/images?page=5", "5", 601], ["/images?page=5", "5", 1440]]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(path);
    const numbers = page.locator("[data-page-numbers]");
    await expect(numbers.locator('[aria-current="page"]')).toHaveText(current);
    await expect(numbers.locator(".page-gap").first()).toBeVisible();
    const fits = await numbers.evaluate(async (row) => {
      await document.fonts.ready;
      const { left, right } = row.getBoundingClientRect();
      return left >= 0 && right <= innerWidth + 1 && [...row.children].every((element) => {
        const rect = element.getBoundingClientRect();
        return rect.left >= left - 1 && rect.right <= right + 1;
      });
    });
    expect(fits, `${path} at ${width}px`).toBe(true);
  }
});

test("narrow home and direct detail return links stay below content and above the footer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 390, 900]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ["/", "/20261112-378k", "/20261124-bpe2"]) {
      await page.goto(path);
      const link = page.getByRole("link", { name: "返回顶部" });
      await page.evaluate(() => window.scrollTo({ top: (document.documentElement.scrollHeight - innerHeight) / 2, behavior: "instant" }));
      await expect(page.locator("body > .back-to-top"), `${path} at ${width}px`).toBeHidden();
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeInViewport({ ratio: 1 });
      expect(await link.evaluate(element => {
        const content = element.parentElement.previousElementSibling.getBoundingClientRect();
        const footer = document.querySelector("body > footer").getBoundingClientRect();
        const link = element.getBoundingClientRect();
        return link.top >= content.bottom && footer.top >= link.bottom + 7;
      }), `${path} at ${width}px`).toBe(true);
      await link.press("Enter");
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      await expect(page.locator(".site-header .brand")).toBeFocused();
    }
  }
});

test("the home tag wall remains clickable beside the narrow return link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const lastTag = page.locator(".tag-cloud a").last();
  const target = await lastTag.getAttribute("href");
  await lastTag.click();
  await expect(page).toHaveURL(url => decodeURIComponent(url.pathname).replace(/\/$/u, "") === decodeURIComponent(target));
});

test("short search and 404 pages put the footer at the viewport bottom", async ({ page }) => {
  for (const path of ["/search", "/not-a-real-xgif-page"]) {
    await page.goto(path);
    if (path === "/search") await expect(page.locator("[data-search-browse]")).toBeVisible();
    const footer = page.getByRole("contentinfo");
    const { y, height } = await footer.boundingBox();
    expect(y + height).toBeCloseTo(page.viewportSize().height, 0);
  }
});

test("the colored tag banner keeps its small count readable", async ({ page }) => {
  await page.goto("/tags/医疗");
  const count = page.locator(".tag-detail-hero .tag-result-count");
  await expect(count).toBeVisible();
  const contrast = await count.evaluate(element => {
    const luminance = (color) => color.match(/\d+/gu).slice(0, 3).map(Number).map(value => value / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
    const fg = luminance(getComputedStyle(element).color);
    const bg = luminance(getComputedStyle(element.closest(".tag-detail-hero")).backgroundColor);
    return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
  });
  expect(contrast).toBeGreaterThanOrEqual(4.5);
});

test("channel navigation has a persistent current marker", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile";
  for (const [path, href] of [["/articles", "/articles"], ["/images?media=animated", "/images"], ["/tags/医疗", "/tags"], ["/browse/articles/1", "/articles"]]) {
    await page.goto(path);
    if (mobile) await page.locator(".mobile-nav summary").click();
    const nav = page.getByRole("navigation", { name: mobile ? "移动端主导航" : "主导航", exact: true });
    const current = nav.locator('[aria-current="page"]');
    await expect(current).toHaveAttribute("href", href);
    if (mobile) await expect(current).toHaveCSS("text-decoration-line", "underline");
    else await expect.poll(() => current.evaluate(link => parseFloat(getComputedStyle(link, "::after").right))).toBe(0);
  }
});
