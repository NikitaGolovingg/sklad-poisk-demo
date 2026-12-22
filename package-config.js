const warehousePackage = {
  // The worker reports the validated release actually used by this page.
  cacheName: null,
  cacheKey(id) {
    return 'warehouse-single-case-shell-' + id;
  },
  // Pixel coordinates in app.js are approved for this specific 1930 × 1320 map.
  mapHash: '208ceddc2641a947950cb0a1acd8b710371e60b4695b735c4b21954051dece09',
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
