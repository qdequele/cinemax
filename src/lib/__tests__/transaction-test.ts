/**
 * expo-sqlite's async transactions share one connection: a second BEGIN while one is open fails, and the first
 * COMMIT ends the other's transaction early. The fake connection below fails the same way, so these tests show
 * that transaction() makes overlapping transactions take turns.
 */
const log: string[] = [];
const mockConn = { open: false };

jest.mock('expo-sqlite', () => ({
  openDatabaseSync: () => ({
    execSync: () => {},
    getFirstSync: () => ({ user_version: 99 }), // no migration to run
    withTransactionSync: (task: () => void) => task(),
    withTransactionAsync: async (task: () => Promise<void>) => {
      if (mockConn.open) throw new Error('cannot start a transaction within a transaction');
      mockConn.open = true;
      try {
        await task();
      } catch (e) {
        mockConn.open = false;
        throw e;
      }
      if (!mockConn.open) throw new Error('cannot commit - no transaction is active');
      mockConn.open = false;
    },
  }),
}));

// eslint-disable-next-line import/first
import { transaction } from '../db';

const tick = () => new Promise((r) => setTimeout(r, 1));

/** A transaction that takes a few turns of the event loop, like a show refresh writing its episodes. */
function work(name: string) {
  return transaction(async () => {
    log.push(`${name} start`);
    await tick();
    await tick();
    log.push(`${name} end`);
  });
}

beforeEach(() => {
  log.length = 0;
  mockConn.open = false;
});

test('overlapping transactions run one after the other', async () => {
  await Promise.all([work('a'), work('b'), work('c')]);
  expect(log).toEqual(['a start', 'a end', 'b start', 'b end', 'c start', 'c end']);
});

test('a failed transaction does not block the next ones', async () => {
  const failing = transaction(async () => {
    await tick();
    throw new Error('boom');
  });
  const next = work('next');
  await expect(failing).rejects.toThrow('boom');
  await next;
  expect(log).toEqual(['next start', 'next end']);
});
