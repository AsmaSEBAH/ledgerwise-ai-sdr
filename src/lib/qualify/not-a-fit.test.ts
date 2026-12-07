import { describe, expect, it } from "vitest";
import { afterWhat, cancelledReason, closedReason, notAFitWhy } from "./not-a-fit";

const criterion = (name: string, verdict: "yes" | "no" | "unknown", reason = "Reason.") => ({ criterion: name, verdict, reason });

describe("notAFitWhy", () => {
  it("says too big when the size check failed", () => {
    expect(notAFitWhy([criterion("us_based", "yes"), criterion("size_fits", "no")])).toBe("too big");
  });

  it("says too small when the size answer starts with the too-small wording", () => {
    const small = criterion("size_fits", "no", "Too small for Ledgerwise: about 2 employees (estimate from linkedin.com).");
    expect(notAFitWhy([criterion("us_based", "yes"), small])).toBe("too small");
    expect(afterWhat([small])).toBe("the size check");
  });

  it("names every failed requirement", () => {
    expect(notAFitWhy([criterion("us_based", "no"), criterion("sells_online", "no"), criterion("size_fits", "no")])).toBe(
      "too big and not based in the US and does not sell online",
    );
  });

  it("falls back to the score when no requirement failed", () => {
    expect(notAFitWhy([criterion("us_based", "unknown"), criterion("size_fits", "unknown")])).toBe("the fit score is too low");
  });
});

describe("the sentences saved when outreach is withdrawn", () => {
  it("closes a conversation with the wording Asma asked for", () => {
    expect(closedReason("too big", "the size check")).toBe("Closed: the company was re-qualified as Not a fit (too big) after the size check");
  });

  it("cancels a draft with the same wording", () => {
    expect(cancelledReason("too big", "the size check")).toBe("Cancelled: the company was re-qualified as Not a fit (too big) after the size check");
  });

  it("says 'the size check' only when size is the reason", () => {
    expect(afterWhat([criterion("size_fits", "no")])).toBe("the size check");
    expect(afterWhat([criterion("us_based", "no")])).toBe("a new check");
    expect(afterWhat([criterion("us_based", "no")], "new research")).toBe("new research");
  });
});
