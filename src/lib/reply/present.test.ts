import { describe, expect, it } from "vitest";
import { conversationState, countByStatus, filterByStatus, newestFirst, presetText, readStatusFilter, SIMULATOR_PRESETS, STATE_ORDER, STATUS_FILTERS } from "./present";

describe("conversationState", () => {
  it("shows the four states a sales person needs, in plain words", () => {
    expect(conversationState("open", "agent").label).toBe("Agent handling");
    expect(conversationState("needs_human", "agent").label).toBe("Needs you");
    expect(conversationState("booked", "agent").label).toBe("Booked");
    expect(conversationState("stopped", "agent").label).toBe("Stopped");
  });

  it("a person who took over is shown as handling it, unless it still needs them", () => {
    expect(conversationState("open", "human").label).toBe("You're handling");
    expect(conversationState("needs_human", "human").label).toBe("Needs you");
  });

  it("lists what needs a person first", () => {
    expect(STATE_ORDER[0]).toBe("needs_you");
  });
});

describe("simulator presets", () => {
  it("covers the seven examples, each with its own text", () => {
    expect(SIMULATOR_PRESETS.map((preset) => preset.key)).toEqual(["question", "objection", "bot", "price", "meeting", "pick", "stop"]);
    expect(new Set(SIMULATOR_PRESETS.map((preset) => preset.text)).size).toBe(7);
  });

  it("maps a key to text, and an unknown key to nothing", () => {
    expect(presetText("stop")).toBe("Please remove me from your list.");
    expect(presetText("<script>")).toBeNull();
  });
});

describe("the Conversations list", () => {
  const at = (iso: string | null) => (iso ? new Date(iso) : null);
  const rows = [
    { id: 1, lastMessageAt: at("2026-12-01T10:00:00Z"), state: conversationState("open", "agent") },
    { id: 2, lastMessageAt: at("2026-12-03T10:00:00Z"), state: conversationState("needs_human", "agent") },
    { id: 3, lastMessageAt: at("2026-12-02T10:00:00Z"), state: conversationState("booked", "agent") },
    { id: 4, lastMessageAt: null, state: conversationState("open", "agent") },
    { id: 5, lastMessageAt: at("2026-12-03T10:00:00Z"), state: conversationState("stopped", "agent") },
  ];

  it("lists the newest conversation first, ties by id, and one with no message last", () => {
    expect(newestFirst(rows).map((row) => row.id)).toEqual([5, 2, 3, 1, 4]);
  });

  it("does not change the list it was given", () => {
    const before = rows.map((row) => row.id);
    newestFirst(rows);
    expect(rows.map((row) => row.id)).toEqual(before);
  });

  it("offers All plus one filter per status, with the same words as the badges", () => {
    expect(STATUS_FILTERS.map((filter) => filter.label)).toEqual(["All", "Needs you", "You're handling", "Agent handling", "Booked", "Stopped", "Closed"]);
  });

  it("reads the status from the address bar, and anything unknown means All", () => {
    expect(readStatusFilter("needs_you")).toBe("needs_you");
    expect(readStatusFilter("booked")).toBe("booked");
    expect(readStatusFilter("<script>")).toBe("all");
    expect(readStatusFilter(undefined)).toBe("all");
    expect(readStatusFilter(["needs_you", "booked"])).toBe("all");
  });

  it("filters by status, and All keeps everything", () => {
    expect(filterByStatus(rows, "needs_you").map((row) => row.id)).toEqual([2]);
    expect(filterByStatus(rows, "agent").map((row) => row.id)).toEqual([1, 4]);
    expect(filterByStatus(rows, "closed")).toEqual([]);
    expect(filterByStatus(rows, "all")).toHaveLength(5);
  });

  it("counts each status, so a chip can show how many it holds", () => {
    expect(countByStatus(rows)).toEqual({ all: 5, needs_you: 1, yours: 0, agent: 2, booked: 1, stopped: 1, closed: 0 });
  });
});
