import { describe, expect, it } from "vitest";
import { detectShopify } from "./shopify";

describe("detectShopify", () => {
  it("recognises a store whose /products.json answers with a product list", () => {
    const productsJson = JSON.stringify({ products: [{ id: 1, title: "Candle" }] });
    expect(detectShopify({ productsJson })).toEqual({ isShopify: true, marker: "products.json" });
  });

  it("recognises an empty product list too (a new store)", () => {
    expect(detectShopify({ productsJson: '{"products":[]}' })).toEqual({ isShopify: true, marker: "products.json" });
  });

  it("recognises Shopify's content delivery network in the page HTML", () => {
    const html = '<link rel="stylesheet" href="//cdn.shopify.com/s/files/1/0001/theme.css">';
    expect(detectShopify({ html })).toEqual({ isShopify: true, marker: "cdn.shopify.com" });
  });

  it("recognises the Shopify.theme script variable", () => {
    expect(detectShopify({ html: "<script>var Shopify = Shopify || {}; Shopify.theme = {};</script>" })).toEqual({
      isShopify: true,
      marker: "Shopify.theme",
    });
  });

  it("recognises a headless store by its myshopify.com address", () => {
    const html = '<script>window.env = { SHOPIFY_ORIGIN: "https://heartsoil.myshopify.com" }</script>';
    expect(detectShopify({ html })).toEqual({ isShopify: true, marker: "myshopify.com" });
  });

  it("does not treat a mere mention of the word Shopify as proof", () => {
    expect(detectShopify({ html: "<p>We also sell on Shopify, Amazon and TikTok Shop.</p>" }).isShopify).toBe(false);
  });

  it("says no for an ordinary site", () => {
    expect(detectShopify({ html: "<html><body>Hello</body></html>", productsJson: "<html>404</html>" })).toEqual({
      isShopify: false,
    });
  });

  it("does not treat other JSON as a Shopify product list", () => {
    expect(detectShopify({ productsJson: '{"error":"not found"}' }).isShopify).toBe(false);
    expect(detectShopify({ productsJson: '{"products":"none"}' }).isShopify).toBe(false);
    expect(detectShopify({ productsJson: "not json at all" }).isShopify).toBe(false);
  });

  it("says no when there is nothing to look at", () => {
    expect(detectShopify({}).isShopify).toBe(false);
    expect(detectShopify({ productsJson: null, html: null }).isShopify).toBe(false);
  });
});
