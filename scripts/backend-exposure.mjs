// Says whether other devices on this network can open the local Supabase. It changes nothing.
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { pathToFileURL } from 'node:url';
export const PORTS = { 54321: 'API', 54322: 'database', 54324: 'test mail' };
/** Addresses of this computer that other devices can use. */
export const lanAddresses = (interfaces = networkInterfaces()) =>
  Object.values(interfaces).flat().filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => a.address);
const answers = (host, port, ms = 800) =>
  new Promise((resolve) => {
    const socket = connect({ host, port });
    const end = (open) => { socket.destroy(); resolve(open); };
    socket.setTimeout(ms, () => end(false));
    socket.once('connect', () => end(true)).once('error', () => end(false));
  });
export async function exposed(hosts = lanAddresses(), ports = Object.keys(PORTS).map(Number)) {
  const open = await Promise.all(hosts.flatMap((host) => ports.map(async (port) => ((await answers(host, port)) ? { host, port } : null))));
  return open.filter(Boolean);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const open = await exposed();
  if (!open.length) console.log('The local Supabase does not answer on a network address of this computer.');
  else {
    console.warn(`WARNING: the local Supabase listens on your network: ${open.map((o) => `${PORTS[o.port] ?? 'port'} ${o.host}:${o.port}`).join(', ')}.`);
    console.warn('Its password and keys are public defaults. On a shared network, turn on the firewall or stop it with `pnpm backend:stop`.');
    console.warn('See docs/engineering/SOCIAL_LOCAL.md. A firewall can block other devices although this computer still gets an answer.');
    if (process.argv.includes('--strict')) process.exitCode = 1;
  }
}
