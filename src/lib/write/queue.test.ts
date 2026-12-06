import { describe, expect, it } from "vitest";
import { idAfterAction, queuePosition, readEmailParam } from "./queue";

const ids = [7, 3, 9, 12];

describe("queuePosition", () => {
  it("says 'Email 1 of 4' for the first, with a next one and no previous one", () => {
    expect(queuePosition(ids, 7)).toEqual({ currentId: 7, position: 1, total: 4, previousId: null, nextId: 3 });
  });

  it("finds an email in the middle and in the last place", () => {
    expect(queuePosition(ids, 9)).toEqual({ currentId: 9, position: 3, total: 4, previousId: 3, nextId: 12 });
    expect(queuePosition(ids, 12)).toEqual({ currentId: 12, position: 4, total: 4, previousId: 9, nextId: null });
  });

  it("shows the first email when none is asked for, or when the one asked for is not waiting any more", () => {
    expect(queuePosition(ids, null)?.currentId).toBe(7);
    expect(queuePosition(ids, 999)?.currentId).toBe(7);
  });

  it("has no position when nothing is waiting", () => {
    expect(queuePosition([], 7)).toBeNull();
    expect(queuePosition([], null)).toBeNull();
  });

  it("works for a single email", () => {
    expect(queuePosition([5], 5)).toEqual({ currentId: 5, position: 1, total: 1, previousId: null, nextId: null });
  });
});

describe("idAfterAction: where to go after an approve or a reject", () => {
  it("goes to the email that followed it", () => {
    expect(idAfterAction(ids, 7)).toBe(3);
    expect(idAfterAction(ids, 3)).toBe(9);
  });

  it("goes to the one before when it was the last", () => {
    expect(idAfterAction(ids, 12)).toBe(9);
  });

  it("goes nowhere when it was the only one", () => {
    expect(idAfterAction([5], 5)).toBeNull();
    expect(idAfterAction([], 5)).toBeNull();
  });

  it("goes to the first when the email was not in the list (already handled elsewhere)", () => {
    expect(idAfterAction(ids, 999)).toBe(7);
  });
});

describe("readEmailParam", () => {
  it("reads a whole positive number", () => {
    expect(readEmailParam("12")).toBe(12);
    expect(readEmailParam(["12", "13"])).toBe(12);
  });

  it("ignores anything else", () => {
    for (const bad of [undefined, "", "0", "-3", "1.5", "abc", "12abc", "<script>", "99999999999999"]) {
      expect(readEmailParam(bad)).toBeNull();
    }
  });
});
