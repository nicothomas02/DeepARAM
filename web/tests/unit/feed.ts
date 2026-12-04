// Data feed routes build synchronously for seconds (overlay and augment picks about 10 s each locally, about twice that
// on CI runners). Loaded back to back with plain awaits they run as one event-loop block, and past 60 s vitest's worker
// RPC times out ("Timeout calling onTaskUpdate") with every test green. feed() hands the worker its event loop back
// before and after each load.
export const tick = () => new Promise<void>((r) => setImmediate(r));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function feed(get: () => Response): Promise<any> {
  await tick();
  const json = await get().json();
  await tick();
  return json;
}
