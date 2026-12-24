const last = new Map<string, Promise<unknown>>();
/** Runs actions with the same key one after another. A failed action does not stop the next one. */
export function inOrder<T>(key: string, action: () => Promise<T>): Promise<T> {
  const run = (last.get(key) ?? Promise.resolve()).then(action, action),
    done = run
      .catch(() => {})
      .then(() => {
        if (last.get(key) === done) last.delete(key);
      });
  last.set(key, done);
  return run;
}
