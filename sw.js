const release = {"version":"0.3.0-preview.12","files":{"index.html":"00e3ecaa33a72689966e002980eb08637e19b2ac085fc72103cde7a9973c32ed","style.css":"fc1120e4608a890548942650f2024cc6f2dd2a46fa799d77be4bd42f41a84986","package-config.js":"b5a61edb30298ec5108a22490e801a2d2b9bddde8e1ccf98a4a886ea95aef557","single-case.js":"1b5c67445982605e8bf217d938be207ac97a73d9fc7ed9ef0a6381b17c5980ed","app.js":"979294bacdeb7c68eeb9b0e542fafd200602fa242c1fe13339b14083b9e3f8aa","plan.jpg":"c798f49ad3537289ac55d516753deb318f4cc43390a9b9cb20bef722923472d1","nopriz.png":"b928873419a25e892ee2d72e693c152053e9b92b705e82d311a8d0cabfbcfc30","demo-shelf.jpg":"a88daa528ad10e6c6ded33bcb9057f92dcbd693ddc6035e7c0d2c858467ac3ef"},"privateCatalog":false,"workingOnly":true,"workerHash":"1deab6fb0ff89d751657efa8df383215e5904137ba5a65fc2f0f826a0f48216e","id":"46a00f976cc6ca3f9d64dcaabf780a46fcf82d09163a549008e05de0e83e2c43"};
const warehousePackage = {
  // The worker reports the validated release actually used by this page.
  cacheName: null,
  cacheKey(id) {
    return 'warehouse-single-case-shell-' + id;
  },
  // Pixel coordinates in app.js are approved for this specific 1930 × 1320 map.
  mapHash: 'c798f49ad3537289ac55d516753deb318f4cc43390a9b9cb20bef722923472d1',
  resources: ['index.html', 'style.css', 'package-config.js', 'single-case.js', 'app.js', 'plan.jpg', 'nopriz.png', 'demo-shelf.jpg'],
  validCatalog(catalog) {
    return catalog?.schema === 2 && !catalog.demo && this.validFolderCatalog(catalog);
  },
  validFolderCatalog(catalog) {
    const {folders, count, searchableCount, revision, shelfEnds} = catalog;
    if (!Array.isArray(folders) || folders.length === 0 || folders.length !== count
      || typeof revision !== 'string' || !revision) return false;
    const ids = new Set();
    const places = new Set();
    const exact = new Set();
    const ranges = [];
    if (shelfEnds !== undefined) {
      if (!shelfEnds || typeof shelfEnds !== 'object' || Array.isArray(shelfEnds)) return false;
      for (const [key, end] of Object.entries(shelfEnds)) {
        if (!/^С-\d{2}-[АБ]-\d+-\d+$/.test(key) || !Number.isSafeInteger(end) || end < 1) return false;
      }
    }
    const validNumber = number => Number.isInteger(number) && number >= 6 && number <= 210300;
    for (const item of folders) {
      if (!item || typeof item.folderId !== 'string' || !item.folderId
        || typeof item.folder !== 'string' || !item.folder || !/^С-\d{2}$/.test(item.rack)
        || !['А', 'Б'].includes(item.side)
        || ![item.row, item.tier, item.position].every(n => Number.isInteger(n) && n > 0)
        || ![item.x, item.y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) return false;
      const place = `${item.rack}-${item.side}-Р${String(item.row).padStart(2,'0')}-Я${String(item.tier).padStart(2,'0')}-П${String(item.position).padStart(3,'0')}`;
      if (item.place !== place || ids.has(item.folderId) || places.has(place)) return false;
      if (item.position > (shelfEnds?.[this.shelfKey(item)] ?? Infinity)) return false;
      ids.add(item.folderId);
      places.add(place);
      if (item.number !== null) {
        if (!validNumber(item.number) || exact.has(item.number) || item.from !== null || item.to !== null) return false;
        exact.add(item.number);
      } else if (item.from !== null || item.to !== null) {
        if (!validNumber(item.from) || !validNumber(item.to) || item.from > item.to) return false;
        ranges.push(item);
      }
    }
    ranges.sort((a,b) => a.from - b.from);
    return searchableCount > 0 && searchableCount === ranges.length + exact.size
      && ranges.every((item,i) => i === 0 || ranges[i-1].to < item.from);
  },
  shelfKey({rack, side, row, tier}) {
    return `${rack}-${side}-${row}-${tier}`;
  },
  lookup(catalog, number) {
    const {folders} = catalog;
    const item = folders.find(folder => folder.number === number)
      ?? folders.find(folder => folder.from !== null && folder.from <= number && number <= folder.to);
    if (!item) return;
    const key = this.shelfKey(item);
    const neighbors = [-1,1].map(offset => folders.find(folder =>
      folder.position === item.position + offset && this.shelfKey(folder) === key) ?? null);
    return {...item, number, neighbors, shelfEnd:catalog.shelfEnds?.[key]};
  }
};

// build.cjs prepends release metadata and package-config.js to this worker.
const scope = self.registration.scope;
const url = name => new URL(name, scope).href;
const resources = Object.keys(release.files);
const cacheName = warehousePackage.cacheKey(release.id);
const ready = url('ready');
const prefix = warehousePackage.cacheKey('');
const clientVersions = new Map();

async function digest(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function checked(response, name, descriptor) {
  if (!response || response.status !== 200 || response.redirected) throw Error('Missing ' + name);
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  const mime = {js:['text/javascript','application/javascript'], css:['text/css'], html:['text/html'],
    json:['application/json'], jpg:['image/jpeg'], png:['image/png']};
  if (!mime[name.split('.').pop()]?.includes(type)) throw Error('Unexpected type for ' + name);
  const bytes = await response.arrayBuffer();
  if (!bytes.byteLength || await digest(bytes) !== descriptor.files[name]) throw Error('Invalid ' + name);
  if (name === 'catalog.json') {
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!descriptor.privateCatalog || !warehousePackage.validCatalog(data)) {
      throw Error('Invalid catalog');
    }
  }
}

async function validate(cache, descriptor) {
  await Promise.all(resources.map(async name => checked(await cache.match(url(name)), name, descriptor)));
}

async function inspect(name) {
  try {
    const marker = await caches.match(ready, {cacheName:name});
    if (!marker) return null;
    let descriptor;
    if (name === cacheName) descriptor = release;
    else {
      descriptor = await marker.json();
      if (!descriptor.workingOnly || descriptor.privateCatalog !== release.privateCatalog) return null;
      const {id, ...metadata} = descriptor;
      if (warehousePackage.cacheKey(id) !== name ||
          await digest(new TextEncoder().encode(JSON.stringify(metadata))) !== id) return null;
    }
    await validate(await caches.open(name), descriptor);
    return {cacheName:name, version:descriptor.version, id:descriptor.id, privateCatalog:descriptor.privateCatalog};
  } catch {
    return null;
  }
}

async function previousNames() {
  const names = (await caches.keys()).reverse();
  return names.filter(name => name !== cacheName &&
    (/^warehouse-(single-case|document-package)-shell-(v\d+|[a-f0-9]{64})$/.test(name) || name === 'warehouse-map-03'));
}

// Cache Storage is shared by all projects on the origin. Remove only this scope's
// own shell entries and never touch the separately imported catalog.
async function retainBackup() {
  if (!await inspect(cacheName)) return;
  const owned = new Set([...warehousePackage.resources,'catalog.json','plan.png','ready'].map(url));
  let retained = false;
  for (const name of await previousNames()) {
    if (!retained && await inspect(name)) {
      retained = true;
      continue;
    }
    const cache = await caches.open(name);
    const entries = (await cache.keys()).filter(key => owned.has(key.url));
    if (!entries.length) continue;
    for (const key of entries) await cache.delete(key);
    if (!(await cache.keys()).length) await caches.delete(name);
  }
}

async function selectRelease() {
  const current = await inspect(cacheName);
  if (current) return current;
  for (const name of await previousNames()) {
    const previous = await inspect(name);
    if (previous) return previous;
  }
  return null;
}

async function download(progress) {
  const existing = await inspect(cacheName);
  if (existing) return existing;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    // All network reads must succeed before the first write. A retry fetches every file.
    const responses = await Promise.all(resources.map(async name => {
      const request = new URL(name, scope);
      request.searchParams.set('release', cacheName);
      const response = await fetch(request, {cache:'no-store', signal:controller.signal});
      await checked(response.clone(), name, release);
      return response;
    }));
    const cache = await caches.open(cacheName);
    await cache.delete(ready);
    for (const [index, response] of responses.entries()) {
      await cache.put(url(resources[index]), response);
      progress?.(index + 1, resources.length);
    }
    await validate(cache, release);
    await cache.put(ready, new Response(JSON.stringify(release)));
    return {cacheName, version:release.version, id:release.id, privateCatalog:release.privateCatalog};
  } finally {
    clearTimeout(timeout);
    controller.abort();
  }
}

let pending;
function prepare(progress) {
  if (!pending) pending = download(progress).finally(() => { pending = null; });
  return pending;
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    for (const name of await previousNames()) {
      if (await caches.match(ready, {cacheName:name})) {
        await prepare();
        break;
      }
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => event.waitUntil((async () => {
  await retainBackup().catch(() => {});
  await self.clients.claim();
  for (const tab of await self.clients.matchAll({type:'window'})) {
    if (tab.url.startsWith(scope) && new URL(tab.url).searchParams.has('refresh-map')) {
      void tab.navigate(scope).catch(() => {});
    }
  }
})()));

self.addEventListener('message', event => {
  const port = event.ports[0];
  const action = event.data?.action;
  if (!port || !['prepare','status'].includes(action)) return;
  event.waitUntil((async () => {
    try {
      const active = action === 'prepare'
        ? await prepare((count,total) => port.postMessage({count,total}))
        : await selectRelease();
      if (action === 'prepare') await retainBackup().catch(() => {});
      if (active && event.source?.id) clientVersions.set(event.source.id, active);
      port.postMessage({active});
    } catch {
      port.postMessage({active:null});
    }
  })());
});

function recoveryPage() {
  return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<p>Подключитесь к интернету и повторите подготовку телефона.</p><a href="./">Повторить</a>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}});
}

// A cached HTML page alone cannot display preparation if a required script was lost.
async function bootstrap(request, name) {
  const saved = await caches.match(url(name), {cacheName});
  if (saved) {
    try {
      await checked(saved.clone(), name, release);
      if (name === 'index.html') {
        await Promise.all(resources.filter(file => file.endsWith('.js')).map(async file =>
          checked(await caches.match(url(file), {cacheName}), file, release)));
      }
      return saved;
    } catch { /* the network may have a good replacement */ }
  }
  try {
    const response = await fetch(request);
    if (!response.ok) throw Error();
    return response;
  } catch {
    if (name !== 'index.html') return Response.error();
    return recoveryPage();
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const navigation = request.mode === 'navigate';
  const name = navigation ? 'index.html' : request.url.slice(scope.length);
  if (!resources.includes(name)) return;
  event.respondWith((async () => {
    if (navigation && clientVersions.size > 20) {
      const live = new Set((await self.clients.matchAll()).map(client => client.id));
      for (const id of clientVersions.keys()) if (!live.has(id)) clientVersions.delete(id);
    }
    const active = (!navigation && clientVersions.get(event.clientId)) || await selectRelease();
    if (!active) return bootstrap(request, name);
    const client = navigation ? event.resultingClientId : event.clientId;
    if (client) clientVersions.set(client, active);
    const cached = await caches.match(url(name), {cacheName:active.cacheName});
    return cached || Response.error();
  })());
});
