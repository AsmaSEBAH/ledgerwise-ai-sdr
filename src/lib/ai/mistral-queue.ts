// Mistral's free plan allows 1 request per second. This is the simplest thing that respects it:
// every request waits until at least MIN_GAP_MS have passed since the previous one started.
// Requests are served in the order they ask, even when several ask at the same time.

export const MISTRAL_MIN_GAP_MS = 1100; // 1 s limit + a small margin for clock and network jitter

export type Clock = {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
};

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

export class RequestSpacer {
  private nextFreeAt = 0;

  constructor(
    private readonly minGapMs: number,
    private readonly clock: Clock = realClock,
  ) {}

  /** Resolves when it is this caller's turn to send a request. */
  async waitForTurn(): Promise<void> {
    // Reserve the slot first, synchronously, so two callers can never get the same one.
    const now = this.clock.now();
    const myTurn = Math.max(now, this.nextFreeAt);
    this.nextFreeAt = myTurn + this.minGapMs;
    const waitMs = myTurn - now;
    if (waitMs > 0) await this.clock.sleep(waitMs);
  }
}

/** One shared spacer for the whole process: all Mistral calls go through it. */
export const mistralSpacer = new RequestSpacer(MISTRAL_MIN_GAP_MS);
