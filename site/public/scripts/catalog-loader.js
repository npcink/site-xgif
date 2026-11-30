const requests = new Map();
const cards = new Map();
const ID = /^\d{8}-[a-z0-9]{4}$/;
export const ARTICLE_TERM_BUCKETS = 32;
// Use the pack after three rounds of shard requests would otherwise be needed.
const ARTICLE_PACK_MIN_PAGES = 12;

export function articleTermBucket(term) {
  let hash = 2166136261;
  for (let i = 0; i < term.length; i++) hash = Math.imul(hash ^ term.charCodeAt(i), 16777619);
  return (hash >>> 0) % ARTICLE_TERM_BUCKETS;
}

const isRecord = item => ID.test(item?.id) && Number.isInteger(item.page) && item.page >= 1;

function load(url, decode) {
  if (!requests.has(url)) {
    const request = fetch(url).then(response => {
      if (!response.ok) throw new Error("catalog-unavailable");
      return decode(response);
    }).catch(error => { requests.delete(url); throw error; });
    requests.set(url, request);
  }
  return requests.get(url);
}

export function createCatalog(root) {
  const { catalogBase: base, catalogKind: kind, catalogTag: tag } = root.dataset;
  if (!/^\/catalog\/[a-f0-9]{20}$/.test(base) || !["articles", "images"].includes(kind)) throw new Error("catalog-config");
  const revision = base.split("/").at(-1);
  const searchGroup = root.hasAttribute("data-search-group");
  const grid = root.querySelector(".article-grid, .masonry-grid");
  // Later pages stay lazy, including sizes=auto, even when the first card is eager.
  const imageSizes = root.dataset.catalogImageSizes
    || (grid.querySelector('img[loading="lazy"]') || grid.querySelector("img"))?.getAttribute("sizes");
  for (const card of grid.children) {
    // Cloning into the active document can fetch even disconnected lazy images.
    // Template contents stay inert until a cached card is restored to the list.
    const template = document.createElement("template");
    template.innerHTML = card.outerHTML;
    cards.set(`${base}/${kind}/${card.dataset.catalogId}`, template.content.firstElementChild);
  }
  let records;
  let search;
  function catalogJson(name, decode) {
    return load(`${base}/${name}.json`, async response => {
      const value = await response.json();
      if (value?.format !== 3 || value.revision !== revision || value.kind !== kind) throw new Error("catalog-format");
      return decode(value);
    });
  }
  async function json(name) {
    return catalogJson(name, value => {
      if (!Array.isArray(value.items) || value.items.some(item => !isRecord(item)
        || (name.startsWith("search-") && typeof item.text !== "string"))) throw new Error("catalog-format");
      return value.items;
    });
  }
  async function shortMatches(terms) {
    const byTerm = await Promise.all(terms.map(async term => {
      const bucket = articleTermBucket(term);
      const { items, postings } = await catalogJson(`article-terms-${bucket}`, value => {
        if (value.bucket !== bucket || !Array.isArray(value.items) || value.items.some(item => !isRecord(item))
          || !value.postings || typeof value.postings !== "object"
          || Array.isArray(value.postings) || Object.values(value.postings).some(items =>
            !Array.isArray(items) || items.some(index => !Number.isInteger(index) || index < 0 || index >= value.items.length))) {
          throw new Error("catalog-format");
        }
        return value;
      });
      return Object.hasOwn(postings, term) ? postings[term].map(index => items[index]) : [];
    }));
    if (byTerm.length === 1) return byTerm[0];
    const secondIds = new Set(byTerm[1].map(item => item.id));
    return byTerm[0].filter(item => secondIds.has(item.id));
  }
  return {
    root, grid,
    total: Number(root.dataset.catalogTotal),
    async matches({ query, source, media, sourceOnly }) {
      const needsSearch = query || (source && !sourceOnly);
      const needsRecords = !searchGroup || !query || Boolean(source || media || tag);
      const terms = [...new Set(query.split(/\s+/u).filter(Boolean))];
      // One or two short terms can use exact postings. Cap fan-out; keep full-text for longer terms.
      if (!search && !needsRecords && kind === "articles" && terms.length && terms.length <= 2
        && terms.every(term => [...term].length <= 2 && !/[\uD800-\uDFFF]/u.test(term))) return shortMatches(terms);
      const [loadedRecords, loadedSearch] = await Promise.all([
        needsRecords ? records ?? json(kind) : null,
        needsSearch ? search ?? json(`search-${kind}`).then(items => new Map(items.map(item => [item.id, item]))) : null,
      ]);
      if (loadedRecords) records = loadedRecords;
      if (needsSearch) search = loadedSearch;
      const candidates = needsRecords ? records : [...search.values()];
      const textFor = item => search.get(item.id)?.text || "";
      return candidates.filter(item => (!tag || item.tags.includes(tag))
        && (!query || terms.every(term => textFor(item).includes(term)))
        && (!source || (sourceOnly ? item.source === source : textFor(item).includes(source)))
        && (!media || (item.mediaTypes || "").split(" ").includes(media)));
    },
    async nodes(items, isCurrent = () => true) {
      const pages = [...new Set(items.filter(item => !cards.has(`${base}/${kind}/${item.id}`)).map(item => item.page))];
      const loadCards = url => load(url, async response => {
        const document = new DOMParser().parseFromString(await response.text(), "text/html");
        const fragment = document.querySelector("[data-catalog-fragment]");
        if (fragment?.dataset.revision !== revision || fragment.dataset.kind !== kind) throw new Error("catalog-fragment");
        for (const card of fragment.children) {
          if (!ID.test(card.dataset.catalogId)) throw new Error("catalog-card");
          const key = `${base}/${kind}/${card.dataset.catalogId}`;
          if (!cards.has(key)) cards.set(key, card);
        }
      });
      const urls = searchGroup && kind === "articles" && pages.length >= ARTICLE_PACK_MIN_PAGES
        ? [`${base}/search-cards`] : pages.map(page => `${base}/cards/${kind}/${page}`);
      // Refill each request slot as it becomes free, without waiting for slower siblings.
      let next = 0, failed = false;
      const fillSlot = async () => {
        try {
          while (!failed && isCurrent() && next < urls.length) await loadCards(urls[next++]);
        } catch (error) {
          failed = true;
          throw error;
        }
      };
      await Promise.all(Array.from({ length: Math.min(urls.length, 4) }, fillSlot));
      if (!isCurrent()) return null;
      return items.map(item => {
        const card = cards.get(`${base}/${kind}/${item.id}`)?.cloneNode(true);
        if (!card) throw new Error("catalog-card-missing");
        const heading = card.querySelector("h2, h3");
        const level = tag || searchGroup ? "h3" : "h2";
        if (heading && heading.localName !== level) {
          const replacement = document.createElement(level);
          replacement.className = heading.className;
          replacement.append(...heading.childNodes);
          heading.replaceWith(replacement);
        }
        for (const image of card.querySelectorAll("img[data-card-src]")) {
          if (imageSizes) image.sizes = imageSizes;
          if (image.dataset.cardSrcset) image.srcset = image.dataset.cardSrcset;
          image.src = image.dataset.cardSrc;
          delete image.dataset.cardSrc;
          delete image.dataset.cardSrcset;
        }
        return card;
      });
    },
  };
}
