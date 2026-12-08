const native = globalThis.ShopAndroid;
const database = native ? null : new Promise((resolve, reject) => {
  const request = indexedDB.open('stockroom', 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('settings');
    request.result.createObjectStore('outbox', { keyPath: 'id' });
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transact(names, mode, action) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(names, mode);
    const stores = Object.fromEntries(names.map((key) => [key, transaction.objectStore(key)]));
    const result = action(stores);
    transaction.oncomplete = () => resolve(result?.result);
    transaction.onabort = () => reject(transaction.error || Error('Local save did not finish.'));
    transaction.onerror = () => reject(transaction.error);
  });
}

export function get(key) {
  if (native) return Promise.resolve(JSON.parse(native.get(key)));
  return transact(['settings'], 'readonly', ({ settings }) => settings.get(key));
}

export function put(key, value) {
  if (native) {
    native.put(key, JSON.stringify(value));
    return Promise.resolve();
  }
  return transact(['settings'], 'readwrite', ({ settings }) => settings.put(value, key));
}

export async function list(account) {
  if (native) return JSON.parse(native.list(account));
  const entries = await transact(['outbox'], 'readonly', ({ outbox }) => outbox.getAll());
  return entries.filter((entry) => entry.account === account).sort((a, b) => a.order - b.order);
}

export async function enqueue(account, event) {
  const entry = { id: event.id, account, order: Date.now(), event, error: '' };
  if (native) {
    native.enqueue(JSON.stringify(entry));
    return;
  }
  await transact(['outbox'], 'readwrite', ({ outbox }) => outbox.add(entry));
  globalThis.navigator?.serviceWorker?.ready.then((registration) => registration.sync?.register('stockroom-outbox')).catch(() => {});
}

export async function finish(account, response) {
  if (native) {
    native.finish(account, JSON.stringify(response));
    return;
  }
  await transact(['settings', 'outbox'], 'readwrite', ({ settings, outbox }) => {
    const request = settings.get('snapshot:' + account);
    request.onsuccess = () => {
      if (!request.result || response.syncedAt >= request.result.syncedAt) {
        settings.put(response, 'snapshot:' + account);
      }
    };
    for (const id of response.accepted) outbox.delete(id);
    for (const { id, reason } of response.rejected) {
      const item = outbox.get(id);
      item.onsuccess = () => { if (item.result) outbox.put({ ...item.result, error: reason }); };
    }
  });
}

export async function api(path, { body, token } = {}) {
  const base = native ? native.apiBase() : '';
  const response = await fetch(base + '/api/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(Error(data.error || 'The request failed.'), { status: response.status });
  return data;
}

export async function syncAccount(session, isActive = () => true) {
  const { token, user } = session;
  const account = user.username;
  const sync = async () => {
    let queued = (await list(account)).filter((entry) => !entry.error);
    do {
      if (!isActive()) return;
      const events = queued.splice(0, 100).map((entry) => entry.event);
      const response = await api('sync', { token, body: { events } });
      await finish(account, response);
    } while (queued.length);
  };
  if (globalThis.navigator?.locks) return navigator.locks.request('stockroom-sync:' + account, sync);
  return sync();
}
