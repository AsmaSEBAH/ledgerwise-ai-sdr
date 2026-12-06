import { describe, expect, it } from "vitest";
import { conversationState, presetText, SIMULATOR_PRESETS, STATE_ORDER } from "./present";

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
