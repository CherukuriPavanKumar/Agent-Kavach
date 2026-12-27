// Runs jobs one after another, in the order they were added.

export function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return function inTurn<T>(job: () => Promise<T>): Promise<T> {
    const result = last.then(job);
    last = result.catch(() => {}); // a failed job doesn't stop the next one
    return result;
  };
}
