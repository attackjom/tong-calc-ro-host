function openCache() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ro-data:' + self.location.pathname.split('/').slice(0, -1).join('/'), 1);
    request.onupgradeneeded = () => request.result.createObjectStore('parts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Cache blocked'));
  });
}

function cachedPart(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('parts').objectStore('parts').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function load(db, key, file) {
  if (db) {
    const cached = await cachedPart(db, key).catch(() => null);
    if (cached?.file === file) return cached.records;
  }
  const response = await fetch(file);
  if (!response.ok) throw new Error(file);
  const records = await response.json();
  if (db) {
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction('parts', 'readwrite');
        transaction.oncomplete = resolve;
        transaction.onabort = () => reject(transaction.error);
        transaction.objectStore('parts').put({ file, records }, key);
      });
    } catch {
      // A storage quota or privacy setting can disable writes.
    }
  }
  return records;
}

self.onmessage = async ({ data: { language, files } }) => {
  const db = await openCache().catch(() => null);
  try {
    const keys = language ? ['item_core', 'item_script', 'item_desc_' + language] : ['monster_core', 'monster_stats'];
    const [core, values, descriptions] = await Promise.all(keys.map(key => load(db, key, files[key])));
    const field = language ? 'script' : 'stats';
    for (const [id, record] of Object.entries(core)) {
      if (id in values) record[field] = values[id];
      if (language) {
        record.scriptName = record.name;
        const text = descriptions[id];
        if (text && typeof text === 'object') {
          Object.assign(record, text);
          if (text.description_en) record.description = text.description_en;
        } else if (id in descriptions) {
          record.description = text;
        }
      }
    }
    self.postMessage(core);
  } catch {
    self.postMessage(null);
  } finally {
    db?.close();
    self.close();
  }
};
