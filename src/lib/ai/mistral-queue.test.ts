import { describe, expect, it } from "vitest";
import { RequestSpacer, type Clock } from "./mistral-queue";

/** A fake clock: sleeping just moves time forward. */
function fakeClock() {
  let time = 10_000;
  const clock: Clock = {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  };
  return { clock, startedAt: () => time };
}

describe("RequestSpacer", () => {
  it("lets the first request go at once", async () => {
    const { clock, startedAt } = fakeClock();
    const before = startedAt();
    await new RequestSpacer(1100, clock).waitForTurn();
    expect(startedAt()).toBe(before);
  });

  it("makes a second request wait for the gap", async () => {
    const { clock, startedAt } = fakeClock();
    const spacer = new RequestSpacer(1100, clock);
    const before = startedAt();
    await spacer.waitForTurn();
    await spacer.waitForTurn();
    expect(startedAt() - before).toBe(1100);
  });

  it("does not wait when enough time has already passed", async () => {
    let time = 0;
    const clock: Clock = { now: () => time, sleep: async (ms) => void (time += ms) };
    const spacer = new RequestSpacer(1100, clock);
    await spacer.waitForTurn();
    time += 5000;
    const before = time;
    await spacer.waitForTurn();
    expect(time).toBe(before);
  });

  it("gives simultaneous callers different turns, one gap apart", async () => {
    let time = 0;
    const clock: Clock = { now: () => time, sleep: async (ms) => void (time += ms) };
    const spacer = new RequestSpacer(1100, clock);
    // Three callers ask in the same instant. Their turns are 0, 1100 and 2200, so the fake clock
    // (which only moves when someone sleeps) must end at 2200: never two callers in the same slot.
    await Promise.all([spacer.waitForTurn(), spacer.waitForTurn(), spacer.waitForTurn()]);
    expect(time).toBe(2200);
  });
});
