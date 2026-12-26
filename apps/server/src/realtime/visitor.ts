import type { IncomingMessage } from 'node:http';

/**
 * Who is asking, as well as we can tell without an account: the address and the browser.
 * The address is found as Express does it for `req.ip`: each trusted proxy added one entry on the right.
 */
export function visitorOf(req: IncomingMessage, proxyHops: number): string {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const addresses = [req.socket.remoteAddress ?? '', ...forwarded.reverse()];
  const ip = addresses[Math.min(proxyHops, addresses.length - 1)];
  return `${ip} ${String(req.headers['user-agent'] ?? '').slice(0, 200)}`;
}
