import { beforeEach, describe, expect, it, vi } from "vitest";

// findOfficialWebsite calls the network; these tests replace the search and the page fetcher.
vi.mock("server-only", () => ({}));
vi.mock("./tavily", () => ({ tavilySearch: vi.fn() }));
vi.mock("./fetch-page", () => ({ fetchDirect: vi.fn(async () => ({ ok: false, status: 404, contentType: "", body: "", finalUrl: "" })) }));

const { tavilySearch } = await import("./tavily");
const { findOfficialWebsite, websiteSearches } = await import("./website");
const search = vi.mocked(tavilySearch);

const hit = (url: string, title = "") => ({ url, title, content: "", rawContent: null, publishedDate: null });

describe("findOfficialWebsite", () => {
  beforeEach(() => search.mockReset());

  it("stops after the first search when it shows the brand's site", async () => {
    search.mockResolvedValueOnce([hit("https://www.amazon.com/stores/Kinfield"), hit("https://kinfield.com/", "Kinfield")]);
    expect(await findOfficialWebsite("Kinfield")).toEqual({ domain: "kinfield.com", url: "https://kinfield.com" });
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("tries ONE more search, worded differently, when the first finds no website", async () => {
    search
      .mockResolvedValueOnce([hit("https://www.amazon.com/stores/Kinfield"), hit("https://www.forbes.com/kinfield-story")])
      .mockResolvedValueOnce([hit("https://shop.kinfield.com/", "Kinfield shop")]);
    expect(await findOfficialWebsite("Kinfield")).toEqual({ domain: "shop.kinfield.com", url: "https://shop.kinfield.com" });
    expect(search.mock.calls.map(([options]) => options.query)).toEqual(websiteSearches("Kinfield"));
    expect(websiteSearches("Kinfield")).toEqual(["Kinfield official website", "Kinfield official site shop"]);
  });

  it("gives up after the second search", async () => {
    search.mockResolvedValue([hit("https://www.etsy.com/shop/Kinfield")]);
    expect(await findOfficialWebsite("Kinfield")).toBeNull();
    expect(search).toHaveBeenCalledTimes(2);
  });
});
