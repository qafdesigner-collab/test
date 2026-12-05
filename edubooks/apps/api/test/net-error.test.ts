import { netError } from '../src/common/net-error';

describe('Clear messages instead of "fetch failed"', () => {
  it('explains an address that does not exist', async () => {
    const e = await fetch('https://no-such-host.invalid/update.zip').catch((x) => x);
    expect(e.message).toBe('fetch failed');
    expect(netError(e, 'https://no-such-host.invalid/update.zip')).toMatch(/could not (find|look up|reach) no-such-host\.invalid/);
  });
  it('explains a refused connection and a timeout', () => {
    expect(netError({ message: 'fetch failed', cause: { code: 'ECONNREFUSED' } }, 'https://a.example/x')).toBe('a.example refused the connection');
    expect(netError({ name: 'TimeoutError', message: 'x' }, 'https://a.example/x')).toMatch(/timed out/);
    expect(netError(new Error('The link answered with HTTP 404'))).toBe('The link answered with HTTP 404');
  });
});
