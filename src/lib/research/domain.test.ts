import { describe, expect, it } from "vitest";
import {
  guessDomains,
  homepageNamesBrand,
  isBlockedDomain,
  nameKey,
  normalizeDomain,
  pickOfficialSite,
  siteDomain,
  websiteShownIn,
} from "./domain";

describe("normalizeDomain", () => {
  it("removes the protocol, www, path, query and port", () => {
    expect(normalizeDomain("https://www.Brand.com/about?x=1")).toBe("brand.com");
    expect(normalizeDomain("http://brand.com:8080/")).toBe("brand.com");
    expect(normalizeDomain("WWW.BRAND.COM")).toBe("brand.com");
    expect(normalizeDomain("brand.com/products")).toBe("brand.com");
  });

  it("keeps real subdomains", () => {
    expect(normalizeDomain("https://shop.brand.com")).toBe("shop.brand.com");
  });

  it("gives the same answer for every way of writing the same site", () => {
    const variants = ["https://brand.com", "http://www.brand.com/", "BRAND.com", "brand.com."];
    expect(new Set(variants.map(normalizeDomain)).size).toBe(1);
  });

  it("returns null for things that are not a website", () => {
    expect(normalizeDomain("")).toBeNull();
    expect(normalizeDomain("not a domain")).toBeNull();
    expect(normalizeDomain("localhost")).toBeNull();
    expect(normalizeDomain("mailto:hi@brand.com")).toBeNull();
    expect(normalizeDomain("hi@brand.com")).toBeNull(); // an email address is not a website
    expect(normalizeDomain("http://10.0.0.1/admin")).toBeNull(); // IP addresses are never fetched
    expect(normalizeDomain("http://[::1]/")).toBeNull();
  });
});

describe("nameKey", () => {
  it("makes different spellings of one brand equal", () => {
    expect(nameKey("Allbirds, Inc.")).toBe("allbirds");
    expect(nameKey("ALLBIRDS")).toBe("allbirds");
    expect(nameKey("The Allbirds Company")).toBe("allbirds");
    expect(nameKey("Allbirds LLC")).toBe("allbirds");
  });

  it("ignores punctuation, spaces and accents", () => {
    expect(nameKey("Thrive  Market")).toBe("thrivemarket");
    expect(nameKey("Crème-de-la-Crème")).toBe("cremedelacreme");
    expect(nameKey("Hearth & Co.")).toBe("hearth");
  });

  it("keeps different brands apart", () => {
    expect(nameKey("Hearth")).not.toBe(nameKey("Heartland"));
  });
});

describe("isBlockedDomain", () => {
  it("blocks marketplaces, job boards, news sites and databases, with their subdomains", () => {
    expect(isBlockedDomain("amazon.com")).toBe(true);
    expect(isBlockedDomain("jobs.lever.co")).toBe(true);
    expect(isBlockedDomain("boards.greenhouse.io")).toBe(true);
    expect(isBlockedDomain("www.crunchbase.com".replace("www.", ""))).toBe(true);
    expect(isBlockedDomain("brand.myshopify.com")).toBe(true);
  });

  it("does not block a brand whose name merely ends with a blocked word", () => {
    expect(isBlockedDomain("notamazon.com")).toBe(false);
    expect(isBlockedDomain("box.com")).toBe(false); // must not match "x.com"
    expect(isBlockedDomain("hearthcandles.com")).toBe(false);
  });

  // Found in a real run: Deviled Egg Co. was given sharktanksuccess.com, a Shark Tank fan site.
  it("blocks TV fan and recap sites, review sites and directories, also ones not on the list", () => {
    for (const domain of [
      "sharktanksuccess.com",
      "sharktankblog.com",
      "allsharktankproducts.com",
      "shark-tank-recap.net",
      "dragonsdenproducts.co.uk",
      "gazettereview.com",
      "bestproductreviews.org",
      "brand.reviewed.com",
      "sportskeeda.com",
      "zippia.com",
      "theorg.com",
      "yellowpages.com",
      "ecommerce-directory.io",
    ]) {
      expect(isBlockedDomain(domain), domain).toBe(true);
    }
  });

  it("matches those name parts on the site's own name only, not on a subdomain", () => {
    expect(isBlockedDomain("deviledeggco.com")).toBe(false);
    expect(isBlockedDomain("ruffliners.com")).toBe(false);
    expect(isBlockedDomain("reviews.deviledeggco.com")).toBe(false);
  });
});

describe("pickOfficialSite", () => {
  it("picks the result whose domain contains the brand name, skipping blocked sites", () => {
    const site = pickOfficialSite("Hearth Candles", [
      { url: "https://www.linkedin.com/company/hearth-candles", title: "Hearth Candles | LinkedIn" },
      { url: "https://www.crunchbase.com/organization/hearth-candles" },
      { url: "https://www.hearthcandles.com/pages/about", title: "About us" },
    ]);
    expect(site).toEqual({ domain: "hearthcandles.com", url: "https://hearthcandles.com" });
  });

  it("matches a domain that adds a word to a short brand name", () => {
    const site = pickOfficialSite("AG1", [{ url: "https://drinkag1.com/products" }]);
    expect(site?.domain).toBe("drinkag1.com");
  });

  it("accepts a title match only on a front page", () => {
    const front = pickOfficialSite("Moonlight Goods", [{ url: "https://mlgoods.co/", title: "Moonlight Goods – Home" }]);
    expect(front?.domain).toBe("mlgoods.co");
    const article = pickOfficialSite("Moonlight Goods", [
      { url: "https://someblog.net/reviews/moonlight-goods-review", title: "Moonlight Goods review" },
    ]);
    expect(article).toBeNull();
  });

  it("returns null when nothing convincing is found", () => {
    expect(pickOfficialSite("Hearth Candles", [{ url: "https://reddit.com/r/candles" }])).toBeNull();
    expect(pickOfficialSite("Hearth Candles", [])).toBeNull();
  });

  it("refuses to guess for a very short name", () => {
    expect(pickOfficialSite("Ab", [{ url: "https://abacus.com" }])).toBeNull();
  });

  // Found in a real run: a complaints site gives each brand its own subdomain.
  it("ignores the brand name in a subdomain of another site, even on its front page", () => {
    expect(pickOfficialSite("Jordan Craig", [{ url: "https://jordan-craig.someforum.com/review.html" }])).toBeNull();
    expect(pickOfficialSite("Jordan Craig", [{ url: "https://jordan-craig.someforum.com/", title: "Jordan Craig reviews" }])).toBeNull();
    const site = pickOfficialSite("Jordan Craig", [
      { url: "https://jordan-craig.someforum.com/", title: "Jordan Craig reviews" },
      { url: "https://www.jordancraig.com/collections/new" },
    ]);
    expect(site?.domain).toBe("jordancraig.com");
  });

  it("still accepts the brand's own subdomain", () => {
    expect(pickOfficialSite("Hearth Candles", [{ url: "https://shop.hearthcandles.com/" }])?.domain).toBe("shop.hearthcandles.com");
  });

  it("never picks a review or complaints site", () => {
    expect(pickOfficialSite("Jordan Craig", [{ url: "https://jordan-craig.pissedconsumer.com/" }])).toBeNull();
    expect(pickOfficialSite("Jordan Craig", [{ url: "https://www.trustpilot.com/review/jordancraig.com" }])).toBeNull();
  });

  it("skips a fan site that names the brand on its front page, and takes the brand's own site", () => {
    const site = pickOfficialSite("Deviled Egg Co.", [
      { url: "https://deviledeggsharktank.com/", title: "Deviled Egg Co. Shark Tank update" },
      { url: "https://deviledeggco.com/about-us", title: "About us" },
    ]);
    expect(site?.domain).toBe("deviledeggco.com");
  });
});

describe("siteDomain", () => {
  it("drops subdomains and keeps two-part endings", () => {
    expect(siteDomain("shop.brand.com")).toBe("brand.com");
    expect(siteDomain("brand.com")).toBe("brand.com");
    expect(siteDomain("jordan-craig.pissedconsumer.com")).toBe("pissedconsumer.com");
    expect(siteDomain("shop.brand.co.uk")).toBe("brand.co.uk");
    expect(siteDomain("brand.co")).toBe("brand.co");
  });
});

describe("websiteShownIn", () => {
  it("accepts a website only when the text really shows it", () => {
    expect(websiteShownIn("ryzesuperfoods.com", "Visit www.RyzeSuperfoods.com for more")).toBe(true);
    // Found in a real run: the model returned a misspelled address that was nowhere in the result.
    expect(websiteShownIn("ryzecoffeel.com", "RYZE Coffee launches in Target stores nationwide")).toBe(false);
  });
});

describe("guessDomains", () => {
  it("guesses brandname.com and brandname.co", () => {
    expect(guessDomains("KittySpout")).toEqual(["kittyspout.com", "kittyspout.co"]);
    expect(guessDomains("Heart & Soil")).toEqual(["heartsoil.com", "heartsoil.co"]);
  });
  it("does not guess for short, ambiguous names", () => {
    expect(guessDomains("AG1")).toEqual([]);
  });
});

describe("homepageNamesBrand", () => {
  it("accepts a home page whose title contains the brand name", () => {
    expect(homepageNamesBrand("KittySpout", "<title>KittySpout™ Water Fountains For Cats</title>")).toBe(true);
  });
  it("accepts a home page whose declared site name contains it", () => {
    const html = '<title>Shop now</title><meta property="og:site_name" content="Heart &amp; Soil Supplements">';
    expect(homepageNamesBrand("Heart & Soil", html)).toBe(true);
  });
  it("rejects a page about something else (a parked domain, another company)", () => {
    expect(homepageNamesBrand("KittySpout", "<title>This domain is for sale</title>")).toBe(false);
    expect(homepageNamesBrand("KittySpout", "<html>no title</html>")).toBe(false);
  });
});
