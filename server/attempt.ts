/** A production build hides errors thrown while a page renders, so pages load through this and show the reason themselves. */
export function attempt<T>(load: () => T): { ok: T } | { problem: string } {
  try { return { ok: load() }; }
  catch (error) {
    console.error(error);
    return { problem: error instanceof Error ? error.message : "Unknown error." };
  }
}
