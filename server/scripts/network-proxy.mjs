// TCP proxy that simulates a mobile network: per-direction base latency + jitter + random spikes
// (what TCP looks like when packets are lost and retransmitted). Keeps byte order.
import net from 'node:net';
export function startProxy({ listen, target, up, down, name }) {
  const sockets = new Set();
  const delayFor = (p) => {
    let d = p.base + Math.random() * p.jitter;
    if (Math.random() < (p.spikeChance || 0)) d += p.spike; // "packet loss" retransmit stall
    return d;
  };
  const pipe = (from, to, p) => {
    let last = 0;
    from.on('data', (chunk) => {
      const at = Math.max(last, Date.now() + delayFor(p));
      last = at;
      setTimeout(() => !to.destroyed && to.write(chunk), at - Date.now());
    });
    from.on('close', () => setTimeout(() => to.destroy(), Math.max(0, last - Date.now()) + 5));
    from.on('error', () => {});
  };
  const server = net.createServer((client) => {
    const upstream = net.connect(target);
    sockets.add(client); sockets.add(upstream);
    client.on('close', () => sockets.delete(client));
    upstream.on('close', () => sockets.delete(upstream));
    pipe(client, upstream, up);
    pipe(upstream, client, down);
  });
  server.listen(listen);
  return {
    name,
    /** Simulate the phone losing its connection: cut every open connection. */
    cutAll() { for (const s of sockets) s.destroy(); },
    close() { this.cutAll(); server.close(); },
  };
}
