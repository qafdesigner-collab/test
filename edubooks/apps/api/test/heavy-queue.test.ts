import { heavy, heavyQueueStatus } from '../src/common/heavy-queue';

describe('Heavy background work runs one job at a time', () => {
  it('starts the next job only when the one before it has finished, even if a job fails', async () => {
    let now = 0; let most = 0; const order: number[] = [];
    const job = (n: number, fail = false) => heavy(`job ${n}`, async () => {
      now++; most = Math.max(most, now); order.push(n);
      await new Promise((r) => setTimeout(r, 20)); now--;
      if (fail) throw new Error('broken PDF');
      return n;
    });
    const all = [job(1), job(2, true), job(3), job(4), job(5)].map((p) => p.catch((e) => e.message));
    await new Promise((r) => setTimeout(r, 5));
    expect(heavyQueueStatus()).toMatchObject({ running: 1, waiting: 4 });
    expect(await Promise.all(all)).toEqual([1, 'broken PDF', 3, 4, 5]);
    expect(most).toBe(1); expect(order).toEqual([1, 2, 3, 4, 5]);
    expect(heavyQueueStatus()).toMatchObject({ running: 0, waiting: 0 });
  });
});
