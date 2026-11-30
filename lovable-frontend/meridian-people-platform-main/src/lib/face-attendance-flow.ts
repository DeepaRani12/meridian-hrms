export type AsyncLock = { current: boolean };

export type SingleFlightResult<T> = { started: false } | { started: true; value: T };

export async function runOnce<T>(
  lock: AsyncLock,
  operation: () => Promise<T>,
): Promise<SingleFlightResult<T>> {
  if (lock.current) return { started: false };
  lock.current = true;
  try {
    return { started: true, value: await operation() };
  } finally {
    lock.current = false;
  }
}
