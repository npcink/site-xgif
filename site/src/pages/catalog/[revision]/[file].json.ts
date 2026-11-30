import type { APIRoute } from "astro";
import { catalogFormat, getCatalog } from "../../../lib/catalog";
import { ARTICLE_TERM_BUCKETS, articleTermBucket } from "../../../../public/scripts/catalog-loader.js";

export async function getStaticPaths() {
  const catalog = await getCatalog();
  const buckets = Array.from({ length: ARTICLE_TERM_BUCKETS }, () => new Map<string, number[]>());
  const items = catalog.search.articles.map(({ id, page }) => ({ id, page }));
  for (const [ordinal, { text }] of catalog.search.articles.entries()) {
    const terms = new Set<string>();
    // Whitespace separates query terms, so postings never need to span it.
    for (const token of text.split(/\s+/u)) {
      const chars = [...token];
      for (const [index, char] of chars.entries()) {
        terms.add(char);
        if (index + 1 < chars.length) terms.add(char + chars[index + 1]);
      }
    }
    for (const term of terms) {
      const postings = buckets[articleTermBucket(term)];
      const existing = postings.get(term);
      if (existing) existing.push(ordinal);
      else postings.set(term, [ordinal]);
    }
  }
  return [
    ...["articles", "images", "search-articles", "search-images"].map(file => ({ params: { revision: catalog.revision, file } })),
    ...buckets.map((postings, bucket) => ({
      params: { revision: catalog.revision, file: `article-terms-${bucket}` },
      // Keep each bucket self-contained without repeating IDs inside every posting.
      props: { bucket, items, postings: Object.fromEntries(postings) },
    })),
  ];
}

export const GET: APIRoute = async ({ params, props }) => {
  if (props.postings) {
    return Response.json({ format: catalogFormat, revision: params.revision, kind: "articles", ...props });
  }
  const catalog = await getCatalog();
  const search = params.file!.startsWith("search-");
  const kind = params.file!.replace("search-", "") as "articles" | "images";
  return Response.json({ format: catalogFormat, revision: catalog.revision, kind, items: (search ? catalog.search : catalog.records)[kind] });
};
