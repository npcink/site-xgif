import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { sortByDate } from "../src/lib/content.ts";
import { ARTICLE_TERM_BUCKETS, articleTermBucket } from "../public/scripts/catalog-loader.js";

const read = file => readFile(new URL(`../dist/${file}`, import.meta.url), "utf8");

test("date sorting breaks ties by stable ID independently of input order", () => {
  const entry = (contentId, date) => ({ data: { contentId, pubDate: new Date(date) } });
  const older = entry("20261124-0abc", "2026-11-24");
  const first = entry("20261125-0abc", "2026-11-25");
  const second = entry("20261125-zabc", "2026-11-25");
  const input = [second, older, first];
  assert.deepEqual(sortByDate(input), [first, second, older]);
  assert.deepEqual(sortByDate([...input].reverse()), [first, second, older]);
  assert.deepEqual(input, [second, older, first]);
});

test("initial archives contain one page, search starts empty, and deferred cards have no active image sources", async () => {
  for (const [name, count] of [["articles", 12], ["images", 24], ["search", 0]]) {
    const html = await read(`${name}/index.html`);
    assert.equal((html.match(/data-search-item/g) || []).length, count, name);
    const base = html.match(/data-catalog-base="([^"]+)"/)[1].slice(1);
    for (const kind of ["articles", "images"]) {
      const metadata = JSON.parse(await read(`${base}/${kind}.json`));
      const search = JSON.parse(await read(`${base}/search-${kind}.json`));
      assert.equal(metadata.revision, search.revision);
      assert.equal(search.format, 3);
      assert.deepEqual(metadata.items.map(({ id, page }) => [id, page]), search.items.map(({ id, page }) => [id, page]));
      assert.equal(new Set(metadata.items.map(item => item.id)).size, metadata.items.length);
      if (kind === "articles") {
        const pack = await read(`${base}/search-cards/index.html`);
        assert.deepEqual([...pack.matchAll(/\sdata-catalog-id="([^"]+)"/gu)].map(match => match[1]), metadata.items.map(item => item.id));
      }
    }
    const fragment = await read(`${base}/cards/images/2/index.html`);
    assert.equal((fragment.match(/data-catalog-id=/g) || []).length, 24);
    assert.doesNotMatch(fragment, /<img\b[^>]*\s(?:src|srcset)=/u);
    assert.match(fragment, /data-card-src=/u);
  }
});

test("every short-term posting matches the public article text and preserves catalog order", async () => {
  const base = (await read("search/index.html")).match(/data-catalog-base="\/([^"]+)"/u)[1];
  const { revision, items } = JSON.parse(await read(`${base}/search-articles.json`));
  const expected = new Map();
  for (const { id, page, text } of items) {
    const terms = new Set();
    for (const [, term] of text.matchAll(/(?=(\S\S?))/gu)) {
      terms.add(term);
      terms.add(String.fromCodePoint(term.codePointAt(0)));
    }
    for (const term of terms) {
      if (!expected.has(term)) expected.set(term, []);
      expected.get(term).push({ id, page });
    }
  }
  let actualCount = 0;
  for (let bucket = 0; bucket < ARTICLE_TERM_BUCKETS; bucket++) {
    const { items: references, postings, ...header } = JSON.parse(await read(`${base}/article-terms-${bucket}.json`));
    assert.deepEqual(header, { format: 3, revision, kind: "articles", bucket });
    assert.deepEqual(references, items.map(({ id, page }) => ({ id, page })));
    for (const [term, matches] of Object.entries(postings)) {
      assert.equal(articleTermBucket(term), bucket, term);
      assert.deepEqual(matches.map(index => references[index]), expected.get(term), term);
      actualCount++;
    }
  }
  assert.equal(actualCount, expected.size);
});

test("article cards do not duplicate the searchable text from the index", async () => {
  const articleTags = html => html.match(/<article\b[^>]*\bclass="article-card\b[^>]*>/gu) || [];
  const archive = await read("articles/index.html");
  const base = archive.match(/data-catalog-base="([^"]+)"/u)[1].slice(1);
  for (const name of ["index.html", "articles/index.html", "tags/哲学/index.html",
    "browse/articles/2/index.html", `${base}/cards/articles/2/index.html`]) {
    const tags = articleTags(await read(name));
    assert.ok(tags.length > 0, name);
    assert.ok(tags.every(tag => !/\sdata-search=/u.test(tag)), name);
  }
});
