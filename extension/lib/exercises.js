// Exercise animations. A few common moves ship inside the extension so they
// work offline; the rest are downloaded from the server the first time they
// are needed and kept in Cache Storage. File names carry a version
// (name.vN.webp), so a changed animation gets a new URL and a fresh download.

import { DEFAULT_SERVER_URL } from '../config.js';

const CACHE = 'nafas-exercises-v1';
const BUNDLED = { 'calf-raises': 'calf-raises.v1.webp' };
const base = () => `${DEFAULT_SERVER_URL.replace(/\/+$/, '')}/exercises`;

let manifest = null;
async function getManifest() {
  if (manifest) return manifest;
  try {
    const res = await fetch(`${base()}/manifest.json`, { cache: 'no-cache' });
    if (res.ok) manifest = await res.json();
  } catch {
    // offline: only bundled moves are available
  }
  return manifest;
}

// Returns a URL usable in <img src>, or null if the move is unavailable.
export async function exerciseUrl(id) {
  const m = await getManifest();
  const remote = m && m.exercises && m.exercises[id];
  const bundled = BUNDLED[id];
  if (bundled && (!remote || remote.file === bundled)) {
    return chrome.runtime.getURL(`exercises/${bundled}`);
  }
  if (!remote) return bundled ? chrome.runtime.getURL(`exercises/${bundled}`) : null;
  const url = `${base()}/${remote.file}`;
  try {
    const cache = await caches.open(CACHE);
    let res = await cache.match(url);
    if (!res) {
      res = await fetch(url);
      if (!res.ok) throw new Error(String(res.status));
      await cache.put(url, res.clone());
    }
    return URL.createObjectURL(await res.blob());
  } catch {
    return bundled ? chrome.runtime.getURL(`exercises/${bundled}`) : null;
  }
}

// Download the given moves ahead of time (e.g. the next routine) so the
// break window does not wait on the network.
export async function prefetch(ids) {
  await Promise.all(ids.map((id) => exerciseUrl(id).then((u) => u && u.startsWith('blob:') && URL.revokeObjectURL(u))));
}
