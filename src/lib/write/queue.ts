// Moving through the emails waiting for review, one at a time. Pure functions: they only work on
// the ordered list of email ids, so they are easy to test.

export type QueuePosition = {
  /** The email shown. */
  currentId: number;
  /** 1-based, for "Email 3 of 12". */
  position: number;
  total: number;
  previousId: number | null;
  nextId: number | null;
};

/**
 * Where `wanted` is in the queue. An address that names an email that is not waiting any more (it was
 * approved in another tab, or the number was typed by hand) falls back to the first one.
 */
export function queuePosition(ids: number[], wanted: number | null): QueuePosition | null {
  if (ids.length === 0) return null;
  const found = wanted === null ? -1 : ids.indexOf(wanted);
  const index = found === -1 ? 0 : found;
  return {
    currentId: ids[index],
    position: index + 1,
    total: ids.length,
    previousId: ids[index - 1] ?? null,
    nextId: ids[index + 1] ?? null,
  };
}

/**
 * Which email to show after `actedId` was approved or rejected (so it leaves the queue): the one that
 * followed it, or the one before it when it was the last, or nothing when the queue is now empty.
 * Computed from the list as it was BEFORE the action.
 */
export function idAfterAction(ids: number[], actedId: number): number | null {
  const index = ids.indexOf(actedId);
  if (index === -1) return ids[0] ?? null;
  return ids[index + 1] ?? ids[index - 1] ?? null;
}

/** Reads ?email= from the address bar: a positive whole number, or nothing. */
export function readEmailParam(value: string | string[] | undefined): number | null {
  const text = Array.isArray(value) ? value[0] : value;
  if (!text || !/^\d{1,9}$/.test(text)) return null;
  const id = Number(text);
  return id > 0 ? id : null;
}
