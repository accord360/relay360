import { Resolver } from "node:dns/promises";
import { createSocket } from "node:dgram";
import { randomBytes } from "node:crypto";
const domainPattern =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export function publicAddress(ip) {
  const [a, b] = ip.split(".").map(Number);
  return (
    ![0, 10, 127].includes(a) &&
    a < 224 &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b >= 16 && b <= 31) &&
    !(a === 192 && b === 168) &&
    !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 198 && (b === 18 || b === 19))
  );
}
function readName(packet, start) {
  let at = start,
    end,
    labels = [],
    seen = new Set();
  for (let i = 0; i < 128; i++) {
    if (at >= packet.length || seen.has(at)) throw Error("Invalid DNS name");
    seen.add(at);
    const n = packet[at++];
    if ((n & 192) === 192) {
      if (at >= packet.length) throw Error();
      end ??= at + 1;
      at = ((n & 63) << 8) | packet[at];
      continue;
    }
    if (n > 63 || at + n > packet.length) throw Error();
    if (!n) return { name: labels.join(".").toLowerCase(), end: end ?? at };
    labels.push(packet.subarray(at, at + n).toString("ascii"));
    at += n;
  }
  throw Error("DNS name too long");
}
export function authoritativeTxt(packet, id, name) {
  if (
    packet.length < 12 ||
    packet.readUInt16BE(0) !== id ||
    (packet.readUInt16BE(2) & 0xfe0f) !== 0x8400 ||
    packet.readUInt16BE(4) !== 1
  )
    return [];
  let question = readName(packet, 12),
    at = question.end;
  if (
    question.name !== name ||
    packet.readUInt16BE(at) !== 16 ||
    packet.readUInt16BE(at + 2) !== 1
  )
    return [];
  at += 4;
  const result = [];
  for (let i = 0; i < packet.readUInt16BE(6); i++) {
    const owner = readName(packet, at);
    at = owner.end;
    if (at + 10 > packet.length) throw Error();
    const type = packet.readUInt16BE(at),
      cls = packet.readUInt16BE(at + 2),
      size = packet.readUInt16BE(at + 8);
    at += 10;
    const end = at + size;
    if (end > packet.length) throw Error();
    if (type === 16 && cls === 1 && owner.name === name) {
      let value = "";
      while (at < end) {
        const n = packet[at++];
        if (at + n > end) throw Error();
        value += packet.subarray(at, at + n).toString("utf8");
        at += n;
      }
      result.push(value);
    }
    at = end;
  }
  return result;
}
async function query(address, name) {
  const socket = createSocket("udp4");
  const id = randomBytes(2).readUInt16BE();
  const header = Buffer.alloc(12);
  header.writeUInt16BE(id);
  header.writeUInt16BE(1, 4);
  const labels = name
    .split(".")
    .map((s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]));
  const packet = Buffer.concat([
    header,
    ...labels,
    Buffer.from([0, 0, 16, 0, 1]),
  ]);
  return await new Promise((resolve, reject) => {
    let finished = false;
    const timer = setTimeout(() => finish(Error("DNS timed out")), 1800);
    const finish = (err, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      socket.close();
      err ? reject(err) : resolve(result);
    };
    socket.once("error", (e) => finish(e));
    socket.once("message", (data) => {
      try {
        finish(null, authoritativeTxt(data, id, name));
      } catch (e) {
        finish(e);
      }
    });
    socket.connect(53, address, () => socket.send(packet));
  });
}
export async function verifyDomain(domain, challenge, dependencies = {}) {
  const resolver =
    dependencies.resolver || new Resolver({ timeout: 1500, tries: 1 });
  const lookup = dependencies.query || query;
  const deadline = Date.now() + 12000;
  if (!domainPattern.test(domain)) return false;
  let zone = domain,
    servers;
  while (zone.includes(".")) {
    if (Date.now() > deadline) return false;
    try {
      servers = await resolver.resolveNs(zone);
      if (servers.length) break;
    } catch {}
    zone = zone.slice(zone.indexOf(".") + 1);
  }
  if (!servers?.length) return false;
  for (const ns of servers.slice(0, 3)) {
    if (Date.now() > deadline) return false;
    let addresses;
    try {
      addresses = await resolver.resolve4(ns);
    } catch {
      continue;
    }
    for (const address of addresses.filter(publicAddress).slice(0, 2)) {
      if (Date.now() > deadline) return false;
      try {
        if ((await lookup(address, `_relay360.${domain}`)).includes(challenge))
          return true;
      } catch {}
    }
  }
  return false;
}
