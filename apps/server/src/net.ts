import { networkInterfaces } from 'node:os';

/** Private IPv4 addresses of this machine, for printing LAN URLs. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}
