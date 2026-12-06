// Is the brand's online store built on Shopify? Decided by CODE, not by the language model:
// either the store's /products.json answers with a product list, or its HTML carries Shopify's
// own markers. Pure function: the caller does the fetching.
// We look for specific markers only. The bare word "Shopify" is not enough: any site can mention it.

export type ShopifyMarker = "products.json" | "cdn.shopify.com" | "myshopify.com" | "Shopify.theme";

export type ShopifyCheck =
  | { isShopify: true; marker: ShopifyMarker }
  | { isShopify: false };

/** True when the text is JSON of the form {"products": [...]}, which is what every Shopify store answers. */
function looksLikeProductsJson(text: string): boolean {
  try {
    const parsed: unknown = JSON.parse(text);
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      Array.isArray((parsed as { products?: unknown }).products)
    );
  } catch {
    return false;
  }
}

export function detectShopify(input: { productsJson?: string | null; html?: string | null }): ShopifyCheck {
  if (input.productsJson && looksLikeProductsJson(input.productsJson)) {
    return { isShopify: true, marker: "products.json" };
  }
  const html = input.html ?? "";
  if (/cdn\.shopify\.com/i.test(html)) return { isShopify: true, marker: "cdn.shopify.com" };
  // Every Shopify store has a <name>.myshopify.com address. Headless stores (their own front end
  // with Shopify behind it) still use it for checkout and the store API.
  if (/[a-z0-9-]+\.myshopify\.com/i.test(html)) return { isShopify: true, marker: "myshopify.com" };
  if (/Shopify\.theme\b/.test(html)) return { isShopify: true, marker: "Shopify.theme" };
  return { isShopify: false };
}

/** The plain-English sentence stored as the fact, naming what the check actually saw. */
export function shopifyFact(marker: ShopifyMarker): string {
  if (marker === "products.json") {
    return "The online store runs on Shopify (its product list is published the way Shopify stores do).";
  }
  if (marker === "myshopify.com") {
    return "The online store runs on Shopify (the site connects to its Shopify store address).";
  }
  return "The online store runs on Shopify (the site loads Shopify's own files).";
}
