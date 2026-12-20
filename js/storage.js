// Scoped to the deployment path. No document or signature data in localStorage.
export async function store(bucket, operation, key, value) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('pdfstudio.' + new URL('../', import.meta.url).pathname + bucket, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(
        'items',
        ['get', 'getAllKeys', 'getAll'].includes(operation) ? 'readonly' : 'readwrite'
      );
      const s = tx.objectStore('items');
      const req =
        operation === 'put'
          ? s.put(value, key)
          : operation === 'getAll'
            ? s.getAll()
            : operation === 'getAllKeys'
              ? s.getAllKeys()
              : s[operation](key);
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
