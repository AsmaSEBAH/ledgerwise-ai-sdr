import { describe, expect, it } from "vitest";
import { extractTitle, findAboutUrl, htmlToText } from "./html-text";

describe("htmlToText", () => {
  it("keeps visible text and drops scripts, styles and tags", () => {
    const html = `<html><head><title>x</title><style>body{color:red}</style></head>
      <body><script>var a = "secret";</script><h1>Hearth &amp; Co.</h1><p>We sell <b>candles</b>.</p></body></html>`;
    const text = htmlToText(html);
    expect(text).toContain("Hearth & Co.");
    expect(text).toContain("We sell candles.");
    expect(text).not.toContain("secret");
    expect(text).not.toContain("color:red");
    expect(text).not.toContain("<");
  });

  it("starts a new line for block elements, so sentences do not run together", () => {
    expect(htmlToText("<p>First line</p><p>Second line</p>")).toBe("First line\nSecond line");
  });

  it("decodes named and numeric entities", () => {
    expect(htmlToText("<p>It&rsquo;s 5&nbsp;stars &#8212; &#x41;</p>")).toBe("It’s 5 stars — A");
  });

  it("leaves unknown entities alone", () => {
    expect(htmlToText("<p>&bogus; here</p>")).toBe("&bogus; here");
  });

  it("removes comments", () => {
    expect(htmlToText("<p>a</p><!-- hidden note --><p>b</p>")).toBe("a\nb");
  });
});

describe("extractTitle", () => {
  it("reads and cleans the page title", () => {
    expect(extractTitle("<title> Hearth &amp; Co. |\n Candles </title>")).toBe("Hearth & Co. | Candles");
  });
  it("returns null when there is no title", () => {
    expect(extractTitle("<html></html>")).toBeNull();
  });
});

describe("findAboutUrl", () => {
  const base = "https://www.hearthcandles.com/";

  it("finds an About link by its address and resolves it", () => {
    const html = '<nav><a href="/collections/all">Shop</a><a href="/pages/about-us">Who we are</a></nav>';
    expect(findAboutUrl(html, base)).toBe("https://www.hearthcandles.com/pages/about-us");
  });

  it("finds an About link by its text when the address says nothing", () => {
    const html = '<a href="/p/17">Our story</a><a href="/p/3">Contact</a>';
    expect(findAboutUrl(html, base)).toBe("https://www.hearthcandles.com/p/17");
  });

  it("prefers a link whose address AND text say about", () => {
    const html = '<a href="/p/17">About</a><a href="/about">About us</a>';
    expect(findAboutUrl(html, base)).toBe("https://www.hearthcandles.com/about");
  });

  it("ignores links to other websites, anchors and email links", () => {
    const html =
      '<a href="https://other.com/about">About</a><a href="#about">About</a><a href="mailto:about@x.com">About</a>';
    expect(findAboutUrl(html, base)).toBeNull();
  });

  it("returns null when there is no About link", () => {
    expect(findAboutUrl('<a href="/cart">Cart</a>', base)).toBeNull();
  });
});
