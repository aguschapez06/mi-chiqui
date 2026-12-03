/* Sincronizacion de fotos y videos de Mi Chiqui */
(function () {
  const configs = [
    { db: "MiChiquiMemories", store: "memories", blobField: "file" },
    { db: "MiChiquiParaVos", store: "recuerdos", blobField: "blob" }
  ];
  let client = null;
  let spaceId = null;
  let channel = null;
  const syncing = new Set();

  function uid() {
    return window.crypto && crypto.randomUUID ? crypto.randomUUID() :
      "mc-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  }

  function openDB(config) {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(config.db);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        if (db.objectStoreNames.contains(config.store)) {
          resolve(db);
          return;
        }
        const nextVersion = db.version + 1;
        db.close();
        const upgrade = indexedDB.open(config.db, nextVersion);
        upgrade.onupgradeneeded = () => {
          const upgradedDb = upgrade.result;
          if (!upgradedDb.objectStoreNames.contains(config.store)) {
            upgradedDb.createObjectStore(config.store, {
              keyPath: "id",
              autoIncrement: config.db === "MiChiquiParaVos"
            });
          }
        };
        upgrade.onsuccess = () => resolve(upgrade.result);
        upgrade.onerror = () => reject(upgrade.error);
      };
    });
  }

  async function allRecords(config) {
    try {
      const db = await openDB(config);
      if (!db.objectStoreNames.contains(config.store)) return [];
      return await new Promise((resolve, reject) => {
        const req = db.transaction(config.store, "readonly").objectStore(config.store).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch (_) { return []; }
  }

  async function putRecord(config, record) {
    const db = await openDB(config);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(config.store, "readwrite");
      tx.objectStore(config.store).put(record);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  async function removeLocal(config, recordUid) {
    const db = await openDB(config);
    const records = await allRecords(config);
    const found = records.find(item => item._mcUid === recordUid);
    if (!found) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(config.store, "readwrite");
      tx.objectStore(config.store).delete(found.id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
  }

  async function publishRecord(config, record) {
    const blob = record[config.blobField];
    if (!(blob instanceof Blob)) return;
    if (!record._mcUid) {
      record._mcUid = uid();
      await putRecord(config, record);
    }
    const lock = config.db + ":" + record._mcUid;
    if (syncing.has(lock)) return;
    syncing.add(lock);
    try {
      const path = spaceId + "/" + config.db + "/" + record._mcUid;
      const uploaded = await client.storage.from("mi-chiqui-media").upload(path, blob, {
        upsert: true, contentType: blob.type || "application/octet-stream"
      });
      if (uploaded.error) throw uploaded.error;
      const metadata = Object.assign({}, record);
      delete metadata[config.blobField];
      const saved = await client.from("couple_shared_data").upsert({
        space_id: spaceId,
        data_key: "media:" + config.db + ":" + record._mcUid,
        data: { kind: "media", dbName: config.db, uid: record._mcUid, blobField: config.blobField, metadata, storagePath: path },
        updated_at: new Date().toISOString()
      }, { onConflict: "space_id,data_key" });
      if (saved.error) throw saved.error;
    } catch (error) {
      console.error("Mi Chiqui: no se pudo sincronizar un archivo multimedia.", error);
    } finally { syncing.delete(lock); }
  }

  async function receiveRecord(data) {
    if (!data || data.kind !== "media" || !configs.some(item => item.db === data.dbName)) return;
    const config = configs.find(item => item.db === data.dbName);
    if (data.deleted) { await removeLocal(config, data.uid); return; }
    const current = await allRecords(config);
    if (current.some(item => item._mcUid === data.uid)) return;
    try {
      const downloaded = await client.storage.from("mi-chiqui-media").download(data.storagePath);
      if (downloaded.error) throw downloaded.error;
      const metadata = Object.assign({}, data.metadata);
      const existingIds = new Set(current.map(item => String(item.id)));
      if (existingIds.has(String(metadata.id))) {
        metadata.id = config.db === "MiChiquiParaVos" ?
          Math.floor(Date.now() + Math.random() * 1000000) : Date.now() + Math.floor(Math.random() * 1000000);
      }
      metadata._mcUid = data.uid;
      metadata[config.blobField] = downloaded.data;
      await putRecord(config, metadata);
      window.dispatchEvent(new CustomEvent("miChiquiSharedMediaChanged", { detail: { dbName: config.db } }));
    } catch (error) { console.error("Mi Chiqui: no se pudo descargar un recuerdo compartido.", error); }
  }

  async function syncAll() {
    if (!client || !spaceId) return;
    const rows = await client.from("couple_shared_data").select("data_key,data").eq("space_id", spaceId).like("data_key", "media:%");
    if (rows.error) { console.error("Mi Chiqui multimedia:", rows.error); return; }
    const cloud = new Map((rows.data || []).map(row => [row.data_key, row.data]));
    for (const config of configs) {
      const local = await allRecords(config);
      for (const record of local) await publishRecord(config, record);
    }
    for (const [key, data] of cloud) {
      if (data && data.kind === "media" && !data.deleted) await receiveRecord(data);
    }
  }

  async function deleteShared(dbName, record) {
    if (!client || !spaceId || !record || !record._mcUid) return;
    const result = await client.from("couple_shared_data").upsert({
      space_id: spaceId,
      data_key: "media:" + dbName + ":" + record._mcUid,
      data: { kind: "media", dbName, uid: record._mcUid, deleted: true },
      updated_at: new Date().toISOString()
    }, { onConflict: "space_id,data_key" });
    if (result.error) console.error("Mi Chiqui: no se pudo sincronizar la eliminacion.", result.error);
    const path = spaceId + "/" + dbName + "/" + record._mcUid;
    const removed = await client.storage.from("mi-chiqui-media").remove([path]);
    if (removed.error) console.error("Mi Chiqui: no se pudo eliminar el archivo remoto.", removed.error);
  }

  function hookIndexedDBWrites() {
    const proto = IDBObjectStore.prototype;
    if (proto.__miChiquiMediaHooked) return;
    Object.defineProperty(proto, "__miChiquiMediaHooked", { value: true });
    const originalAdd = proto.add;
    const originalPut = proto.put;
    const originalDelete = proto.delete;
    function tracked(original) {
      return function () {
        const store = this;
        const args = arguments;
        const dbName = store.transaction.db.name;
        const config = configs.find(item => item.db === dbName && item.store === store.name);
        const req = original.apply(store, args);
        if (!config) return req;
        req.addEventListener("success", () => {
          const key = req.result;
          Promise.resolve().then(async () => {
            const db = await openDB(config);
            const get = db.transaction(config.store, "readonly").objectStore(config.store).get(key);
            get.onsuccess = () => { if (get.result) publishRecord(config, get.result); };
          }).catch(error => console.error(error));
        });
        return req;
      };
    }
    proto.add = tracked(originalAdd);
    proto.put = tracked(originalPut);
    proto.delete = function (key) {
      const store = this;
      const config = configs.find(item => item.db === store.transaction.db.name && item.store === store.name);
      if (!config) return originalDelete.call(store, key);
      const get = store.get(key);
      let oldRecord = null;
      get.onsuccess = () => { oldRecord = get.result || null; };
      const req = originalDelete.call(store, key);
      req.addEventListener("success", () => {
        if (oldRecord && oldRecord._mcUid) deleteShared(config.db, oldRecord);
      });
      return req;
    };
  }

  function start() {
    client = window.miChiquiSupabase;
    spaceId = window.miChiquiSpaceId;
    if (!client || !spaceId) return;
    hookIndexedDBWrites();
    syncAll();
    if (channel) client.removeChannel(channel);
    channel = client.channel("mi-chiqui-media-" + spaceId)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "couple_shared_data",
        filter: "space_id=eq." + spaceId
      }, payload => {
        const row = payload.new;
        if (row && row.data_key && row.data_key.startsWith("media:")) receiveRecord(row.data);
      }).subscribe();
  }

  window.miChiquiSyncMedia = syncAll;
  document.addEventListener("miChiquiCloudReady", start);
  if (window.miChiquiSupabase && window.miChiquiSpaceId) start();
})();
