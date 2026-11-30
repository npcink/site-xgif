import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { imageArchiveFor, waitForCatalog } from "./archive-helpers.mjs";

async function selectedImage(locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect.poll(() => locator.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true);
  const selected = await locator.evaluate(image => ({
    url: image.currentSrc, slot: image.getBoundingClientRect().width, sizes: image.sizes,
  }));
  const bytes = await readFile(new URL(`../../dist${new URL(selected.url).pathname}`, import.meta.url));
  return { ...selected, metadata: await sharp(bytes, { animated: true }).metadata(), bytes: bytes.length };
}

test("animated cards fetch a static poster and open the complete animation on click", async ({ page }) => {
  await imageArchiveFor(page, "20261112-6ix8");
  const card = page.locator('main .image-card[href="/20261112-6ix8"]');
  const poster = await selectedImage(card.locator("img"));
  expect(poster.metadata.pages || 1).toBe(1);
  expect(poster.bytes).toBeLessThan(100000);
  await expect(card.locator(".image-count")).toHaveText("动图");
  await card.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAttribute("aria-busy", "false");
  const main = dialog.locator(".single-image-media > img");
  await expect(main).not.toHaveAttribute("data-animation-src", /.+/u);
  const animation = await selectedImage(main);
  expect(animation.metadata.pages).toBe(88);
  expect(animation.url).not.toBe(poster.url);
  expect(animation.bytes).toBeGreaterThan(poster.bytes);
  await expect(dialog.locator("[data-gallery-original]")).toHaveAttribute("href", /https:\/\/img\.xgif\.cn\/memes\/3cb0df/);
});

test("heavy detail paints a poster while playback is pending, then shows the same full animation", async ({ page, request }) => {
  const html = await (await request.get("/20261112-6ix8")).text();
  const sources = html.match(/\sdata-animation-srcset="([^"]+)"/u)[1].split(",").map(entry => entry.trim().split(/\s+/u)[0]);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let requests = 0;
  await page.route(url => sources.includes(url.pathname), async route => {
    requests++;
    await pending;
    await route.continue();
  });
  await page.goto("/20261112-6ix8", { waitUntil: "domcontentloaded" });
  const image = page.locator("main .single-image-media > img");
  try {
    await expect.poll(() => requests).toBe(1);
    await expect(image).toBeVisible();
    expect((await selectedImage(image)).metadata.pages || 1).toBe(1);
  } finally { release(); }
  await expect(image).not.toHaveAttribute("data-animation-src", /.+/u);
  expect((await selectedImage(image)).metadata.pages).toBe(88);
  expect(requests).toBe(1);
});

test("heavy detail with JavaScript disabled visibly retains automatic playback", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto("/20261112-6ix8");
    await expect(page.locator(".single-image-media > img")).toBeHidden();
    const fallback = page.locator(".single-image-media noscript img");
    await expect(fallback).toBeVisible();
    expect((await selectedImage(fallback)).metadata.pages).toBe(88);
  } finally { await context.close(); }
});

test("failed playback leaves the poster visible and the original accessible", async ({ page, request }) => {
  const html = await (await request.get("/20261112-6ix8")).text();
  const sources = html.match(/\sdata-animation-srcset="([^"]+)"/u)[1].split(",").map(entry => entry.trim().split(/\s+/u)[0]);
  await page.route(url => sources.includes(url.pathname), route => route.fulfill({ status: 503 }));
  const failure = page.waitForResponse(response => sources.includes(new URL(response.url()).pathname));
  await page.goto("/20261112-6ix8");
  expect((await failure).status()).toBe(503);
  const poster = page.locator("main .single-image-media > img[data-animation-src]");
  await expect(poster).toBeVisible();
  expect((await selectedImage(poster)).metadata.pages || 1).toBe(1);
  await expect(page.locator("main [data-gallery-original]")).toHaveAttribute("href", /https:\/\/img\.xgif\.cn\/memes\/3cb0df/);
});

test("late playback cannot repopulate a closed image dialog", async ({ page, request }) => {
  const html = await (await request.get("/20261112-6ix8")).text();
  const sources = html.match(/\sdata-animation-srcset="([^"]+)"/u)[1].split(",").map(entry => entry.trim().split(/\s+/u)[0]);
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route(url => sources.includes(url.pathname), async route => {
    await pending;
    await route.continue();
  });
  await imageArchiveFor(page, "20261112-6ix8");
  const playback = page.waitForRequest(url => sources.includes(new URL(url.url()).pathname));
  const card = page.locator('main .image-card[href="/20261112-6ix8"]');
  const dialog = page.locator("[data-detail-dialog]");
  try {
    await card.click();
    await playback;
    await expect(dialog.locator("img[data-animation-src]")).toBeVisible();
    await dialog.getByRole("button", { name: "关闭详情" }).click();
    await expect(dialog).toBeHidden();
  } finally { release(); }
  await card.click();
  await expect(dialog.locator(".single-image-media > img")).not.toHaveAttribute("data-animation-src", /.+/u);
  await expect(dialog.locator(".single-image-media > img")).toHaveCount(1);
  expect((await selectedImage(dialog.locator(".single-image-media > img"))).metadata.pages).toBe(88);
});

test("card sizes follow responsive columns on first load and after pagination", async ({ page }) => {
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/images");
    await waitForCatalog(page);
    const image = page.locator("main .image-card img").first();
    await expect(image).toHaveAttribute("loading", "eager");
    await expect(image).toHaveAttribute("fetchpriority", "high");
    expect(await page.locator('main .image-card img[fetchpriority="high"]').count()).toBe(1);
    const lazyImage = page.locator("main .image-card img").nth(1);
    await expect(lazyImage).toHaveAttribute("sizes", /^auto, /);
    const firstSizes = await lazyImage.getAttribute("sizes");
    await page.getByRole("navigation", { name: "图片分页" }).getByRole("button", { name: "下一页" }).click();
    await waitForCatalog(page);
    await expect(page.locator("main .image-card img").first()).toHaveAttribute("sizes", firstSizes);
    await expect(page.locator("main .image-card img").first()).toHaveAttribute("loading", "lazy");
    expect(await page.locator('main .image-card img[fetchpriority="high"]').count()).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("high density image requests fit measured card slots", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  try {
    const page = await context.newPage();
    await imageArchiveFor(page, "20261112-cbac");
    const image = await selectedImage(page.locator('main .image-card[href="/20261112-cbac"] img'));
    // Three-column cards need 640/960px at 2x, never the full 1920px source.
    expect(image.metadata.width).toBeGreaterThanOrEqual(image.slot);
    expect(image.metadata.width).toBeLessThanOrEqual(960);
    expect(image.sizes).toContain("33.333vw");
  } finally { await context.close(); }
});
