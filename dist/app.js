(() => {
  var __defProp = Object.defineProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // js/database.js
  var DB_NAME = "zubayya-bds";
  var DB_VERSION = 1;
  var STORES = ["settings", "clients", "services", "documents", "payments", "counters", "audit"];
  var MIGRATIONS = [
    // v0 -> v1: initial schema
    (db) => {
      db.createObjectStore("settings", { keyPath: "key" });
      const clients = db.createObjectStore("clients", { keyPath: "id" });
      clients.createIndex("name", "nameLower", { unique: false });
      clients.createIndex("archived", "archived", { unique: false });
      const services = db.createObjectStore("services", { keyPath: "id" });
      services.createIndex("category", "category", { unique: false });
      const docs = db.createObjectStore("documents", { keyPath: "id" });
      docs.createIndex("number", "number", { unique: true });
      docs.createIndex("type", "type", { unique: false });
      docs.createIndex("clientId", "clientId", { unique: false });
      docs.createIndex("status", "status", { unique: false });
      docs.createIndex("updatedAt", "updatedAt", { unique: false });
      const pays = db.createObjectStore("payments", { keyPath: "id" });
      pays.createIndex("invoiceId", "invoiceId", { unique: false });
      pays.createIndex("clientId", "clientId", { unique: false });
      pays.createIndex("date", "date", { unique: false });
      db.createObjectStore("counters", { keyPath: "key" });
      const audit = db.createObjectStore("audit", { keyPath: "seq", autoIncrement: true });
      audit.createIndex("at", "at", { unique: false });
    }
  ];
  var dbPromise = null;
  var upgradedFrom = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("This browser does not support IndexedDB, so data cannot be saved."));
        return;
      }
      const req2 = indexedDB.open(DB_NAME, DB_VERSION);
      req2.onupgradeneeded = (e) => {
        const db = req2.result;
        const from = e.oldVersion || 0;
        if (from > 0) upgradedFrom = from;
        for (let v = from; v < DB_VERSION; v++) MIGRATIONS[v](db, req2.transaction);
      };
      req2.onsuccess = () => {
        const db = req2.result;
        db.onversionchange = () => {
          db.close();
          alertReload();
        };
        resolve(db);
      };
      req2.onerror = () => reject(req2.error || new Error("Could not open the database."));
      req2.onblocked = () => reject(new Error("The database is open in another tab with an older version. Close other tabs of this app and reload."));
    });
    return dbPromise;
  }
  function alertReload() {
    const el2 = document.createElement("div");
    el2.className = "alert alert-warning";
    el2.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:999";
    el2.textContent = "The app was updated in another tab. Please reload this page.";
    document.body.appendChild(el2);
  }
  function promisify(req2) {
    return new Promise((resolve, reject) => {
      req2.onsuccess = () => resolve(req2.result);
      req2.onerror = () => reject(req2.error);
    });
  }
  async function transaction(stores, mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("Transaction was cancelled."));
      Promise.resolve().then(() => fn(tx)).then((r) => {
        result = r;
      }).catch((err) => {
        try {
          tx.abort();
        } catch (_) {
        }
        reject(err);
      });
    });
  }
  var req = promisify;
  async function get(store, key) {
    return transaction([store], "readonly", (tx) => promisify(tx.objectStore(store).get(key)));
  }
  async function getAll(store) {
    return transaction([store], "readonly", (tx) => promisify(tx.objectStore(store).getAll()));
  }
  async function getAllByIndex(store, index, value) {
    return transaction([store], "readonly", (tx) => promisify(tx.objectStore(store).index(index).getAll(value)));
  }
  async function count(store) {
    return transaction([store], "readonly", (tx) => promisify(tx.objectStore(store).count()));
  }
  async function put(store, value) {
    return transaction([store], "readwrite", (tx) => promisify(tx.objectStore(store).put(value)));
  }
  async function add(store, value) {
    return transaction([store], "readwrite", (tx) => promisify(tx.objectStore(store).add(value)));
  }
  async function remove(store, key) {
    return transaction([store], "readwrite", (tx) => promisify(tx.objectStore(store).delete(key)));
  }
  async function getSetting(key, fallback = null) {
    const row = await get("settings", key);
    return row ? row.value : fallback;
  }
  async function setSetting(key, value) {
    await put("settings", { key, value, updatedAt: (/* @__PURE__ */ new Date()).toISOString() });
    notifyChange("settings", key);
    return value;
  }
  async function logAudit(action, details = {}) {
    try {
      await add("audit", { at: (/* @__PURE__ */ new Date()).toISOString(), action, ...details });
    } catch (e) {
      console.warn("Audit log write failed", e);
    }
  }
  async function recentAudit(limit = 10) {
    return transaction(["audit"], "readonly", (tx) => new Promise((resolve, reject) => {
      const out = [];
      const cur = tx.objectStore("audit").openCursor(null, "prev");
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c || out.length >= limit) {
          resolve(out);
          return;
        }
        out.push(c.value);
        c.continue();
      };
      cur.onerror = () => reject(cur.error);
    }));
  }
  async function nextId(prefix, pad = 3) {
    return transaction(["counters"], "readwrite", async (tx) => {
      const store = tx.objectStore("counters");
      const key = `id:${prefix}`;
      const row = await promisify(store.get(key)) || { key, value: 0 };
      row.value += 1;
      await promisify(store.put(row));
      return `${prefix}-${String(row.value).padStart(pad, "0")}`;
    });
  }
  async function storageStatus() {
    const out = { usage: null, quota: null, persisted: null };
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        out.usage = est.usage;
        out.quota = est.quota;
      }
      if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted();
    } catch (_) {
    }
    return out;
  }
  async function requestPersistence() {
    try {
      if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
    } catch (_) {
    }
    return false;
  }
  var listeners = /* @__PURE__ */ new Set();
  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }
  function notifyChange(store, key) {
    listeners.forEach((fn) => {
      try {
        fn(store, key);
      } catch (e) {
        console.error(e);
      }
    });
  }
  async function storeCounts() {
    const out = {};
    for (const s of STORES) out[s] = await count(s);
    return out;
  }

  // js/router.js
  var routes = [];
  var current = { cleanup: null, guard: null };
  var onNavigate = () => {
  };
  var lastHash = "";
  function addRoute(pattern, loader, meta = {}) {
    const keys = [];
    const re = new RegExp("^" + pattern.replace(/\/:(\w+)\?/g, (_, k) => {
      keys.push(k);
      return "(?:/([^/]+))?";
    }).replace(/:(\w+)/g, (_, k) => {
      keys.push(k);
      return "([^/]+)";
    }) + "/?$");
    routes.push({ pattern, re, keys, loader, meta });
  }
  function setNavigateHandler(fn) {
    onNavigate = fn;
  }
  function setLeaveGuard(fn) {
    current.guard = fn;
  }
  function navigate(path) {
    const target = "#" + (path.startsWith("/") ? path : "/" + path);
    if (location.hash === target) handle();
    else location.hash = target;
  }
  function replacePath(path) {
    history.replaceState(null, "", "#" + path);
    lastHash = location.hash;
  }
  function currentPath() {
    return (location.hash || "#/").slice(1) || "/";
  }
  async function handle() {
    const [path, qs] = currentPath().split("?");
    if (current.guard && lastHash && lastHash !== location.hash) {
      const ok = await current.guard();
      if (!ok) {
        history.replaceState(null, "", lastHash);
        return;
      }
    }
    let match = null;
    for (const r of routes) {
      const m = r.re.exec(path);
      if (m) {
        match = { route: r, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1] ? decodeURIComponent(m[i + 1]) : void 0])) };
        break;
      }
    }
    if (!match) {
      navigate("/dashboard");
      return;
    }
    match.params.query = Object.fromEntries(new URLSearchParams(qs || ""));
    lastHash = location.hash;
    if (typeof current.cleanup === "function") {
      try {
        current.cleanup();
      } catch (e) {
        console.error(e);
      }
    }
    current = { cleanup: null, guard: null };
    const old = document.getElementById("view");
    const container = old.cloneNode(false);
    old.replaceWith(container);
    onNavigate(match.route.meta, path);
    try {
      container.innerHTML = '<div class="boot">Loading\u2026</div>';
      const cleanup = await match.route.loader(container, match.params);
      current.cleanup = cleanup;
    } catch (err) {
      console.error(err);
      container.innerHTML = "";
      const box = document.createElement("div");
      box.className = "alert alert-error";
      box.textContent = "This page could not be loaded: " + (err && err.message ? err.message : String(err));
      container.appendChild(box);
    }
    container.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function startRouter() {
    window.addEventListener("hashchange", handle);
    if (!location.hash || location.hash === "#" || location.hash === "#/") history.replaceState(null, "", "#/dashboard");
    handle();
  }

  // js/ui/dom.js
  var RAW = /* @__PURE__ */ Symbol("raw");
  function raw(str) {
    return { [RAW]: true, value: String(str ?? "") };
  }
  function esc(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function render(v) {
    if (v === null || v === void 0 || v === false) return "";
    if (Array.isArray(v)) return v.map(render).join("");
    if (typeof v === "object" && v[RAW]) return v.value;
    return esc(v);
  }
  function html(strings, ...values) {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
    return raw(out);
  }
  function toNode(markup) {
    const tpl = document.createElement("template");
    tpl.innerHTML = (typeof markup === "object" && markup[RAW] ? markup.value : String(markup)).trim();
    return tpl.content.childElementCount === 1 && tpl.content.childNodes.length === 1 ? tpl.content.firstElementChild : tpl.content;
  }
  function mount(el2, markup) {
    el2.innerHTML = typeof markup === "object" && markup[RAW] ? markup.value : String(markup);
    return el2;
  }
  var $ = (sel, root = document) => root.querySelector(sel);
  function on(root, type, selector, handler) {
    const fn = (e) => {
      const target = e.target.closest(selector);
      if (target && root.contains(target)) handler(e, target);
    };
    root.addEventListener(type, fn);
    return () => root.removeEventListener(type, fn);
  }
  function debounce(fn, ms = 300) {
    let t2;
    return (...args) => {
      clearTimeout(t2);
      t2 = setTimeout(() => fn(...args), ms);
    };
  }
  function formData(form) {
    const out = {};
    for (const el2 of Array.from(form.elements)) {
      if (!el2.name || el2.disabled) continue;
      if (el2.type === "checkbox") out[el2.name] = el2.checked;
      else if (el2.type === "radio") {
        if (el2.checked) out[el2.name] = el2.value;
      } else out[el2.name] = el2.value;
    }
    return out;
  }
  function readImageFile(file, max = 800) {
    return new Promise((resolve, reject) => {
      if (!file) {
        resolve(null);
        return;
      }
      if (!/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.type)) {
        reject(new Error("Please choose a PNG, JPG, WEBP or SVG image."));
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error("The image is larger than 8 MB. Please choose a smaller file."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("The image could not be read."));
      reader.onload = () => {
        if (file.type === "image/svg+xml") {
          resolve(reader.result);
          return;
        }
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL("image/png"));
        };
        img.onerror = () => reject(new Error("The image could not be opened."));
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  async function downloadBlob(blob, filename) {
    if (window.claude && typeof window.claude.use === "function") {
      const downloads = await window.claude.use("downloads").catch(() => null);
      if (downloads) {
        try {
          await downloads.save({ filename, data: blob });
          return true;
        } catch (e) {
          if (e && e.code === "declined") return false;
          throw new Error(e && e.message ? e.message : "The file could not be saved here.");
        }
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4e3);
    return true;
  }

  // js/ui/icons.js
  var P = {
    dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    quotation: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/>',
    invoice: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    payment: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6.5 15h4"/>',
    receipt: '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z"/><path d="m9 11 2 2 4-4"/>',
    clients: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
    services: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    backup: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    chevronLeft: '<path d="m15 18-6-6 6-6"/>',
    chevronUp: '<path d="m18 15-6-6-6 6"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    chevronRight: '<path d="m9 18 6-6-6-6"/>',
    upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5M12 3v12"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5M12 15V3"/>',
    bank: '<path d="M3 10h18L12 4z"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18"/>',
    phone: '<rect x="6" y="2.5" width="12" height="19" rx="2.5"/><path d="M11 18h2"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1.2"/><circle cx="17.5" cy="10.5" r="1.2"/><circle cx="8.5" cy="7.5" r="1.2"/><circle cx="6.5" cy="12.5" r="1.2"/><path d="M12 2a10 10 0 0 0 0 20 1.7 1.7 0 0 0 1.3-2.8 1.7 1.7 0 0 1 1.3-2.8H17a5 5 0 0 0 5-5C22 6 17.5 2 12 2z"/>',
    language: '<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>',
    hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    wallet: '<path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15v-4"/><path d="M18 12a2 2 0 0 0 0 4h4v-4z"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    refresh: '<path d="M21 12a9 9 0 0 1-15 6.7L3 16"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
    wifiOff: '<path d="m2 2 20 20M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5.2-2.8M19 13a10 10 0 0 0-2.3-1.6M2 8.8a15 15 0 0 1 4.2-2.6M22 8.8A15 15 0 0 0 10.7 5M12 20h.01"/>'
  };
  function icon(name, cls = "") {
    return raw(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || P.file}</svg>`);
  }

  // js/ui/feedback.js
  var toastRoot;
  function toast(message, type = "success", ms = 3500) {
    if (!toastRoot) {
      toastRoot = document.createElement("div");
      toastRoot.className = "toasts";
      toastRoot.setAttribute("role", "status");
      toastRoot.setAttribute("aria-live", "polite");
      document.body.appendChild(toastRoot);
    }
    const ic = { success: "checkCircle", error: "alert", warning: "alert", info: "info" }[type] || "info";
    const el2 = toNode(html`<div class="toast toast-${type}">${icon(ic)}<div>${message}</div></div>`);
    toastRoot.appendChild(el2);
    setTimeout(() => el2.remove(), type === "error" ? Math.max(ms, 6e3) : ms);
  }
  function modal({ title, body, actions = [], size = "", onAction, onOpen }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const backdrop = toNode(html`
      <div class="modal-backdrop" role="presentation">
        <div class="modal ${size ? "modal-" + size : ""}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div class="modal-head">
            <h2 id="modal-title">${title}</h2>
            <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="Close">${icon("x")}</button>
          </div>
          <div class="modal-body"></div>
          ${actions.length ? html`<div class="modal-foot">${actions.map((a, i) => html`
            <button type="button" class="btn ${a.kind ? "btn-" + a.kind : ""}" data-idx="${i}">${a.label}</button>`)}</div>` : ""}
        </div>
      </div>`);
      const bodyEl = backdrop.querySelector(".modal-body");
      if (body instanceof Node) bodyEl.appendChild(body);
      else bodyEl.appendChild(toNode(body));
      document.body.appendChild(backdrop);
      const close = (value) => {
        document.removeEventListener("keydown", onKey, true);
        window.removeEventListener("hashchange", onRoute);
        backdrop.remove();
        if (prevFocus && prevFocus.focus) prevFocus.focus();
        resolve(value);
      };
      const onKey = (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close(null);
        }
        if (e.key === "Tab") {
          const f = Array.from(backdrop.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')).filter((x) => !x.disabled && x.offsetParent !== null);
          if (!f.length) return;
          const first = f[0], last = f[f.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };
      document.addEventListener("keydown", onKey, true);
      const onRoute = () => {
        if (backdrop.isConnected) close(null);
      };
      window.addEventListener("hashchange", onRoute);
      backdrop.addEventListener("mousedown", (e) => {
        if (e.target === backdrop) close(null);
      });
      backdrop.querySelector("[data-close]").addEventListener("click", () => close(null));
      backdrop.querySelectorAll("[data-idx]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const a = actions[Number(btn.dataset.idx)];
          if (onAction) {
            btn.disabled = true;
            let keep;
            try {
              keep = await onAction(a.value, backdrop.querySelector(".modal"));
            } finally {
              btn.disabled = false;
            }
            if (keep === false) return;
          }
          close(a.value);
        });
      });
      const modalEl = backdrop.querySelector(".modal");
      if (onOpen) onOpen(modalEl);
      const auto = modalEl.querySelector("[autofocus]") || modalEl.querySelector("input, select, textarea") || modalEl.querySelector(`[data-idx="${Math.max(actions.findIndex((a) => a.autofocus), 0)}"]`);
      if (auto) setTimeout(() => auto.focus(), 0);
    });
  }
  async function confirmDialog({ title, message, confirmLabel = "Confirm", danger = false, cancelLabel = "Cancel" }) {
    const v = await modal({
      title,
      body: html`<p style="margin:0">${message}</p>`,
      actions: [
        { label: cancelLabel, value: false },
        { label: confirmLabel, value: true, kind: danger ? "danger-solid" : "primary", autofocus: !danger }
      ]
    });
    return v === true;
  }
  async function typedConfirm({ title, message, word = "DELETE", confirmLabel = "Delete" }) {
    const v = await modal({
      title,
      body: html`<p>${message}</p>
      <div class="field"><label for="typed-confirm">Type <strong>${word}</strong> to confirm</label>
      <input id="typed-confirm" class="input" autocomplete="off"></div>`,
      actions: [{ label: "Cancel", value: false }, { label: confirmLabel, value: true, kind: "danger-solid" }],
      onAction: (val, m) => {
        if (!val) return true;
        const ok = m.querySelector("#typed-confirm").value.trim() === word;
        if (!ok) {
          toast(`Type ${word} exactly to continue.`, "warning");
          return false;
        }
        return true;
      }
    });
    return v === true;
  }

  // js/defaults.js
  var APP_VERSION = "1.0.1";
  var TEMPLATE_VERSION = 2;
  var DOC_TYPES = ["quotation", "invoice", "receipt"];
  var DOC_TYPE_LABELS = {
    quotation: "Quotation",
    invoice: "Invoice",
    receipt: "Payment Receipt"
  };
  function defaultProfile() {
    return {
      fullName: "Zubayya Nowsin",
      brandName: "Zubayya Nowsin",
      title: "Video Editor | Social Media Content Strategist | Creative Professional",
      description: "",
      email: "",
      phone: "",
      whatsapp: "",
      website: "",
      address: "",
      logo: null,
      // data URL
      signature: null,
      // data URL
      signatureName: "Zubayya Nowsin"
    };
  }
  var PAYMENT_TYPES = {
    bank: { label: "Bank Transfer", short: "BANK" },
    bkash: { label: "bKash", short: "bK" },
    nagad: { label: "Nagad", short: "NG" },
    rocket: { label: "Rocket", short: "RK" },
    custom: { label: "Other / Custom", short: "\u2022\u2022\u2022" }
  };
  var PAYMENT_FIELDS = {
    bank: ["accountHolder", "bankName", "branch", "accountNumber", "accountType", "routingNumber", "swift", "instructions"],
    bkash: ["accountHolder", "mobileNumber", "walletType", "instructions"],
    nagad: ["accountHolder", "mobileNumber", "walletType", "instructions"],
    rocket: ["accountHolder", "mobileNumber", "walletType", "instructions"],
    custom: ["methodName", "accountHolder", "accountNumber", "instructions"]
  };
  var PAYMENT_FIELD_LABELS = {
    methodName: "Method name",
    accountHolder: "Account holder name",
    bankName: "Bank name",
    branch: "Branch",
    accountNumber: "Account number",
    accountType: "Account type",
    routingNumber: "Routing number",
    swift: "SWIFT code (optional)",
    mobileNumber: "Mobile banking number",
    walletType: "Account type",
    instructions: "Payment instructions"
  };
  function newPaymentMethod(type) {
    return {
      id: "pm_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      type,
      label: PAYMENT_TYPES[type].label,
      enabled: true,
      accountHolder: "",
      bankName: "",
      branch: "",
      accountNumber: "",
      accountType: "Savings",
      routingNumber: "",
      swift: "",
      mobileNumber: "",
      walletType: "Personal",
      methodName: "",
      instructions: ""
    };
  }
  var CURRENCIES = {
    BDT: { symbol: "\u09F3", name: "Bangladeshi Taka", grouping: "indian" },
    USD: { symbol: "$", name: "US Dollar", grouping: "western" },
    EUR: { symbol: "\u20AC", name: "Euro", grouping: "western" },
    GBP: { symbol: "\xA3", name: "British Pound", grouping: "western" },
    INR: { symbol: "\u20B9", name: "Indian Rupee", grouping: "indian" }
  };
  function defaultPreferences() {
    return {
      defaultLanguage: "en",
      // 'en' | 'bn'
      bnNumerals: "bn",
      // numerals used in Bangla documents: 'bn' | 'en'
      defaultCurrency: "BDT",
      dateFormat: "DD MMM YYYY",
      // 'DD MMM YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD'
      quotationValidityDays: 15,
      invoiceDueDays: 7,
      backupReminderDays: 7,
      // Which Bangla wording to use for document titles (see DICT in localization.js)
      bnTitles: { quotation: "quotation", invoice: "invoice", receipt: "receipt" }
    };
  }
  function defaultNumbering() {
    return {
      quotation: { prefix: "QT", format: "{PREFIX}-{YYYY}-{SEQ}", digits: 3, yearlyReset: true },
      invoice: { prefix: "INV", format: "{PREFIX}-{YYYY}-{SEQ}", digits: 3, yearlyReset: true },
      receipt: { prefix: "RC", format: "{PREFIX}-{YYYY}-{SEQ}", digits: 3, yearlyReset: true }
    };
  }
  var SECTION_DEFAULTS = {
    quotation: {
      projectOverview: true,
      projectScope: true,
      deliverables: true,
      timeline: true,
      milestones: true,
      paymentTerms: true,
      revisionPolicy: true,
      terms: true,
      notes: true,
      paymentInstructions: false,
      signature: true,
      clientContact: true
    },
    invoice: {
      projectOverview: false,
      paymentTerms: true,
      terms: true,
      notes: true,
      paymentInstructions: true,
      paymentHistory: true,
      signature: true,
      clientContact: true
    },
    receipt: {
      paymentBreakdown: true,
      notes: true,
      signature: true,
      clientContact: true
    }
  };
  var SECTION_LABELS = {
    projectOverview: "Project overview",
    projectScope: "Project scope",
    deliverables: "Services & deliverables",
    timeline: "Timeline",
    milestones: "Milestones",
    paymentTerms: "Payment terms",
    revisionPolicy: "Revision policy",
    terms: "Terms & conditions",
    notes: "Notes",
    paymentInstructions: "Payment instructions",
    paymentHistory: "Payment history",
    paymentBreakdown: "Payment breakdown",
    signature: "Signature",
    clientContact: "Client contact details"
  };
  function defaultTemplate(type) {
    return {
      version: TEMPLATE_VERSION,
      primaryColor: "#6D55A5",
      accentColor: "#EEE9F7",
      textColor: "#25232A",
      font: "inter",
      // 'inter' (Inter + Noto Sans Bengali) | 'noto' (Noto Sans Bengali for all) | 'system'
      headerLayout: "classic",
      // 'classic' | 'centered' | 'band'
      footerLayout: "contact",
      // 'contact' | 'simple' | 'minimal'
      tableStyle: "lined",
      // 'lined' | 'striped' | 'bordered' | 'minimal'
      pageSize: "A4",
      // 'A4' | 'Letter'
      margins: { top: 16, right: 16, bottom: 16, left: 16 },
      // millimetres
      showLogo: true,
      showSignature: true,
      contact: { email: true, phone: true, whatsapp: true, website: true, address: true },
      sections: { ...SECTION_DEFAULTS[type] },
      // Added in template version 2. The defaults reproduce the version 1 look,
      // so documents frozen before these options existed render unchanged.
      logoSize: "medium",
      // 'small' | 'medium' | 'large'
      showTagline: true,
      // professional title under the brand name
      bodySize: "normal",
      // 'small' | 'normal' | 'large' body text
      tableHead: "accent",
      // table heading fill: 'accent' | 'primary'
      columns: { sl: true, unit: true },
      footerText: { en: "", bn: "" },
      // own line for the "Thank-you line" footer; empty = default wording
      signatureCaption: { en: "", bn: "" }
      // empty = "Authorized Signature"
    };
  }
  function defaultTemplates() {
    return Object.fromEntries(DOC_TYPES.map((t2) => [t2, defaultTemplate(t2)]));
  }
  var STARTER_SERVICES = [
    { nameEn: "Talking Head Video Editing", nameBn: "\u099F\u0995\u09BF\u0982 \u09B9\u09C7\u09A1 \u09AD\u09BF\u09A1\u09BF\u0993 \u098F\u09A1\u09BF\u099F\u09BF\u0982", category: "Video Editing", rate: 0, unit: "Video" },
    { nameEn: "Motion Graphics", nameBn: "\u09AE\u09CB\u09B6\u09A8 \u0997\u09CD\u09B0\u09BE\u09AB\u09BF\u0995\u09CD\u09B8", category: "Motion Design", rate: 0, unit: "Video" },
    { nameEn: "Social Media Content Design", nameBn: "\u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u09AE\u09BF\u09A1\u09BF\u09AF\u09BC\u09BE \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09A1\u09BF\u099C\u09BE\u0987\u09A8", category: "Design", rate: 0, unit: "Design" },
    { nameEn: "Video Advertisement", nameBn: "\u09AD\u09BF\u09A1\u09BF\u0993 \u09AC\u09BF\u099C\u09CD\u099E\u09BE\u09AA\u09A8", category: "Video Production", rate: 0, unit: "Video" },
    { nameEn: "Content Strategy", nameBn: "\u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09B8\u09CD\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u099F\u09C7\u099C\u09BF", category: "Strategy", rate: 0, unit: "Month" },
    { nameEn: "Social Media Management", nameBn: "\u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u09AE\u09BF\u09A1\u09BF\u09AF\u09BC\u09BE \u09AE\u09CD\u09AF\u09BE\u09A8\u09C7\u099C\u09AE\u09C7\u09A8\u09CD\u099F", category: "Management", rate: 0, unit: "Month" },
    { nameEn: "UGC / Product Presentation", nameBn: "\u0987\u0989\u099C\u09BF\u09B8\u09BF / \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AA\u09CD\u09B0\u09C7\u099C\u09C7\u09A8\u09CD\u099F\u09C7\u09B6\u09A8", category: "Video Production", rate: 0, unit: "Video" },
    { nameEn: "Multimedia Production", nameBn: "\u09AE\u09BE\u09B2\u09CD\u099F\u09BF\u09AE\u09BF\u09A1\u09BF\u09AF\u09BC\u09BE \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09B6\u09A8", category: "Video Production", rate: 0, unit: "Project" }
  ];

  // js/settings-data.js
  function deepMerge(base, over) {
    if (!over || typeof over !== "object" || Array.isArray(over)) return over === void 0 ? base : over;
    const out = { ...base };
    for (const [k, v] of Object.entries(over)) {
      out[k] = base && typeof base[k] === "object" && base[k] !== null && !Array.isArray(base[k]) ? deepMerge(base[k], v) : v;
    }
    return out;
  }
  async function getProfile() {
    return deepMerge(defaultProfile(), await getSetting("profile", {}));
  }
  async function saveProfile(p) {
    await setSetting("profile", p);
    await logAudit("settings.profile", { label: "Business profile updated" });
  }
  async function getPreferences() {
    return deepMerge(defaultPreferences(), await getSetting("preferences", {}));
  }
  async function savePreferences(p) {
    await setSetting("preferences", p);
    await logAudit("settings.preferences", { label: "Language and document preferences updated" });
  }
  async function getNumbering() {
    return deepMerge(defaultNumbering(), await getSetting("numbering", {}));
  }
  async function saveNumbering(n) {
    await setSetting("numbering", n);
    await logAudit("settings.numbering", { label: "Numbering settings updated" });
  }
  async function getPaymentMethods() {
    return await getSetting("paymentMethods", []) || [];
  }
  async function savePaymentMethods(list2) {
    await setSetting("paymentMethods", list2);
    await logAudit("settings.payments", { label: "Payment methods updated" });
  }
  function completeTemplate(type, cfg) {
    return deepMerge(defaultTemplate(type), cfg || {});
  }
  async function getTemplates() {
    const saved = await getSetting("templates", {}) || {};
    return Object.fromEntries(DOC_TYPES.map((t2) => [t2, deepMerge(defaultTemplate(t2), saved[t2] || {})]));
  }
  async function saveTemplate(type, cfg) {
    const all = await getSetting("templates", {}) || {};
    all[type] = cfg;
    await setSetting("templates", all);
    await logAudit("settings.design", { label: `Design settings updated (${type})` });
  }
  async function isSetupComplete() {
    return !!(await getSetting("setup", null))?.completed;
  }
  async function markSetupComplete() {
    await setSetting("setup", { completed: true, at: (/* @__PURE__ */ new Date()).toISOString() });
  }

  // js/ui/fields.js
  var uid = 0;
  var nextId2 = (name) => `f-${name}-${++uid}`;
  function wrap({ id, label, required, hint, cls = "" }, control) {
    return html`<div class="field ${cls}">
    ${label ? html`<label for="${id}">${label}${required ? html`<span class="req" aria-hidden="true">*</span>` : ""}</label>` : ""}
    ${control}
    ${hint ? html`<div class="hint">${hint}</div>` : ""}
    <div class="error-text" role="alert"></div>
  </div>`;
  }
  function textField({ name, label, value = "", type = "text", placeholder = "", required, hint, cls, attrs = "", lang }) {
    const id = nextId2(name);
    return wrap({ id, label, required, hint, cls }, html`<input class="input" id="${id}" name="${name}" type="${type}" value="${value ?? ""}" placeholder="${placeholder}" ${required ? raw("required") : ""} ${lang ? raw(`lang="${lang}"`) : ""} ${raw(attrs)}>`);
  }
  function textArea({ name, label, value = "", rows = 3, placeholder = "", required, hint, cls, lang }) {
    const id = nextId2(name);
    return wrap({ id, label, required, hint, cls }, html`<textarea class="input" id="${id}" name="${name}" rows="${rows}" placeholder="${placeholder}" ${lang ? raw(`lang="${lang}"`) : ""}>${value ?? ""}</textarea>`);
  }
  function selectField({ name, label, value, options, required, hint, cls }) {
    const id = nextId2(name);
    const opts = Array.isArray(options) ? options : Object.entries(options).map(([v, l]) => ({ value: v, label: l }));
    return wrap({ id, label, required, hint, cls }, html`<select class="input" id="${id}" name="${name}">
    ${opts.map((o) => html`<option value="${o.value}" ${String(o.value) === String(value) ? raw("selected") : ""}>${o.label}</option>`)}
  </select>`);
  }
  function numberField({ name, label, value = "", min, max, step = "1", suffix, required, hint, cls }) {
    const id = nextId2(name);
    const input = html`<input class="input" id="${id}" name="${name}" type="number" inputmode="decimal" value="${value}" step="${step}" ${min !== void 0 ? raw(`min="${min}"`) : ""} ${max !== void 0 ? raw(`max="${max}"`) : ""}>`;
    return wrap({ id, label, required, hint, cls }, suffix ? html`<div class="input-group">${input}<span class="addon">${suffix}</span></div>` : input);
  }
  function switchField({ name, label, checked, hint }) {
    return html`<div class="field">
    <label class="switch"><input type="checkbox" name="${name}" ${checked ? raw("checked") : ""}><span class="track"></span><span>${label}</span></label>
    ${hint ? html`<div class="hint">${hint}</div>` : ""}
  </div>`;
  }
  function checkField({ name, label, checked }) {
    return html`<label class="check"><input type="checkbox" name="${name}" ${checked ? raw("checked") : ""}><span>${label}</span></label>`;
  }
  function segmented({ name, label, value, options, cls }) {
    const opts = Array.isArray(options) ? options : Object.entries(options).map(([v, l]) => ({ value: v, label: l }));
    return html`<div class="field ${cls || ""}" role="radiogroup" aria-label="${label || name}">
    ${label ? html`<span class="field-label">${label}</span>` : ""}
    <div class="segmented">
      ${opts.map((o) => html`<label><input type="radio" name="${name}" value="${o.value}" ${String(o.value) === String(value) ? raw("checked") : ""}><span>${o.label}</span></label>`)}
    </div>
  </div>`;
  }
  function colorField({ name, label, value, hint }) {
    const id = nextId2(name);
    return wrap({ id, label, hint }, html`<div class="color-field" data-color-field>
    <input type="color" value="${value}" aria-label="${label} picker" data-color-picker>
    <input class="input" id="${id}" name="${name}" value="${value}" maxlength="7" data-color-text>
  </div>`);
  }
  function bindColorFields(root) {
    root.querySelectorAll("[data-color-field]").forEach((wrapEl) => {
      const picker = wrapEl.querySelector("[data-color-picker]");
      const text = wrapEl.querySelector("[data-color-text]");
      picker.addEventListener("input", () => {
        text.value = picker.value.toUpperCase();
        text.dispatchEvent(new Event("input", { bubbles: true }));
      });
      text.addEventListener("input", () => {
        if (/^#[0-9a-f]{6}$/i.test(text.value)) picker.value = text.value;
      });
    });
  }
  function imageField({ name, label, value, hint, wide }) {
    const id = nextId2(name);
    return html`<div class="field" data-image-field="${name}">
    <span class="field-label">${label}</span>
    <div class="image-upload">
      <div class="image-preview ${wide ? "wide" : ""}" data-image-preview>${value ? html`<img src="${value}" alt="${label}">` : "No image"}</div>
      <div class="stack" style="gap:8px">
        <div class="row">
          <label class="btn btn-sm" for="${id}">${icon("upload")} Upload</label>
          <input id="${id}" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="sr-only" data-image-input>
          <button type="button" class="btn btn-sm btn-ghost" data-image-remove ${value ? "" : raw("hidden")}>Remove</button>
        </div>
        ${hint ? html`<div class="hint">${hint}</div>` : ""}
      </div>
    </div>
  </div>`;
  }
  function searchBox({ name = "q", placeholder = "Search", value = "" }) {
    return html`<div class="search">${icon("search")}<input class="input" type="search" name="${name}" placeholder="${placeholder}" value="${value}" aria-label="${placeholder}"></div>`;
  }
  function badge(text, tone = "") {
    return html`<span class="badge ${tone ? "badge-" + tone : ""}">${text}</span>`;
  }
  function emptyState({ iconName = "file", title, text, action }) {
    return html`<div class="empty">
    <div class="empty-icon">${icon(iconName)}</div>
    <h3>${title}</h3>
    ${text ? html`<p>${text}</p>` : ""}
    ${action || ""}
  </div>`;
  }

  // js/localization.js
  var DICT = {
    // Document titles
    quotation: { en: "Quotation", bn: "\u0995\u09CB\u099F\u09C7\u09B6\u09A8" },
    quotationAlt: { en: "Quotation", bn: "\u09AE\u09C2\u09B2\u09CD\u09AF \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09BE\u09AC" },
    invoice: { en: "Invoice", bn: "\u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8" },
    invoiceAlt: { en: "Bill", bn: "\u09AC\u09BF\u09B2" },
    receipt: { en: "Payment Receipt", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09B0\u09BF\u09B8\u09BF\u09AA\u09CD\u099F" },
    receiptAlt: { en: "Payment Receipt", bn: "\u0985\u09B0\u09CD\u09A5 \u0997\u09CD\u09B0\u09B9\u09A3\u09C7\u09B0 \u09B0\u09B8\u09BF\u09A6" },
    // Parties
    client: { en: "Client", bn: "\u0995\u09CD\u09B2\u09BE\u09AF\u09BC\u09C7\u09A8\u09CD\u099F" },
    clientAlt: { en: "Client", bn: "\u0997\u09CD\u09B0\u09BE\u09B9\u0995" },
    billedTo: { en: "Billed To", bn: "\u09AC\u09BF\u09B2 \u09AA\u09CD\u09B0\u09BE\u09AA\u0995" },
    preparedFor: { en: "Prepared For", bn: "\u09AF\u09BE\u09B0 \u099C\u09A8\u09CD\u09AF \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09C1\u09A4" },
    receivedFrom: { en: "Received From", bn: "\u09AF\u09BE\u09B0 \u0995\u09BE\u099B \u09A5\u09C7\u0995\u09C7 \u0997\u09C3\u09B9\u09C0\u09A4" },
    from: { en: "From", bn: "\u09AA\u09CD\u09B0\u09C7\u09B0\u0995" },
    contactPerson: { en: "Contact Person", bn: "\u09AF\u09CB\u0997\u09BE\u09AF\u09CB\u0997\u0995\u09BE\u09B0\u09C0" },
    company: { en: "Company", bn: "\u09AA\u09CD\u09B0\u09A4\u09BF\u09B7\u09CD\u09A0\u09BE\u09A8" },
    email: { en: "Email", bn: "\u0987\u09AE\u09C7\u0987\u09B2" },
    phone: { en: "Phone", bn: "\u09AB\u09CB\u09A8" },
    whatsapp: { en: "WhatsApp", bn: "\u09B9\u09CB\u09AF\u09BC\u09BE\u099F\u09B8\u0985\u09CD\u09AF\u09BE\u09AA" },
    website: { en: "Website", bn: "\u0993\u09AF\u09BC\u09C7\u09AC\u09B8\u09BE\u0987\u099F" },
    address: { en: "Address", bn: "\u09A0\u09BF\u0995\u09BE\u09A8\u09BE" },
    // Document info
    quotationNo: { en: "Quotation No.", bn: "\u0995\u09CB\u099F\u09C7\u09B6\u09A8 \u09A8\u0982" },
    invoiceNo: { en: "Invoice No.", bn: "\u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8 \u09A8\u0982" },
    receiptNo: { en: "Receipt No.", bn: "\u09B0\u09B8\u09BF\u09A6 \u09A8\u0982" },
    issueDate: { en: "Issue Date", bn: "\u0987\u09B8\u09CD\u09AF\u09C1\u09B0 \u09A4\u09BE\u09B0\u09BF\u0996" },
    validUntil: { en: "Valid Until", bn: "\u09AE\u09C7\u09AF\u09BC\u09BE\u09A6" },
    dueDate: { en: "Due Date", bn: "\u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09C7\u09B0 \u09B6\u09C7\u09B7 \u09A4\u09BE\u09B0\u09BF\u0996" },
    receiptDate: { en: "Receipt Date", bn: "\u09B0\u09B8\u09BF\u09A6\u09C7\u09B0 \u09A4\u09BE\u09B0\u09BF\u0996" },
    paymentDate: { en: "Payment Date", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09A4\u09BE\u09B0\u09BF\u0996" },
    project: { en: "Project", bn: "\u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F" },
    relatedQuotation: { en: "Quotation Ref.", bn: "\u09B8\u0982\u09B6\u09CD\u09B2\u09BF\u09B7\u09CD\u099F \u09AA\u09CD\u09B0\u09B8\u09CD\u09A4\u09BE\u09AC" },
    relatedInvoice: { en: "Invoice Ref.", bn: "\u09B8\u0982\u09B6\u09CD\u09B2\u09BF\u09B7\u09CD\u099F \u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8" },
    // Sections
    projectOverview: { en: "Project Overview", bn: "\u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F\u09C7\u09B0 \u09B8\u09BE\u09B0\u09B8\u0982\u0995\u09CD\u09B7\u09C7\u09AA" },
    projectScope: { en: "Project Scope", bn: "\u0995\u09BE\u099C\u09C7\u09B0 \u09AA\u09B0\u09BF\u09A7\u09BF" },
    deliverables: { en: "Services & Deliverables", bn: "\u09B8\u09C7\u09AC\u09BE \u0993 \u09B8\u09B0\u09AC\u09B0\u09BE\u09B9\u09AF\u09CB\u0997\u09CD\u09AF \u0995\u09BE\u099C" },
    timeline: { en: "Timeline", bn: "\u09B8\u09AE\u09AF\u09BC\u09B8\u09C2\u099A\u09BF" },
    milestones: { en: "Milestones", bn: "\u09A7\u09BE\u09AA\u09B8\u09AE\u09C2\u09B9" },
    paymentTerms: { en: "Payment Terms", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09B6\u09B0\u09CD\u09A4\u09BE\u09AC\u09B2\u09BF" },
    advancePayment: { en: "Advance Payment", bn: "\u0985\u0997\u09CD\u09B0\u09BF\u09AE \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F" },
    deliveryTimeline: { en: "Delivery Timeline", bn: "\u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF\u09B0 \u09B8\u09AE\u09AF\u09BC" },
    revisionPolicy: { en: "Revision Policy", bn: "\u09B0\u09BF\u09AD\u09BF\u09B6\u09A8 \u09A8\u09C0\u09A4\u09BF" },
    terms: { en: "Terms & Conditions", bn: "\u09B6\u09B0\u09CD\u09A4\u09BE\u09AC\u09B2\u09BF" },
    notes: { en: "Notes", bn: "\u09A8\u09CB\u099F" },
    paymentInstructions: { en: "Payment Instructions", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09A8\u09BF\u09B0\u09CD\u09A6\u09C7\u09B6\u09A8\u09BE" },
    paymentHistory: { en: "Payment History", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u0987\u09A4\u09BF\u09B9\u09BE\u09B8" },
    // Table
    sl: { en: "#", bn: "\u0995\u09CD\u09B0\u09AE" },
    service: { en: "Service", bn: "\u09B8\u09C7\u09AC\u09BE" },
    description: { en: "Description", bn: "\u09AC\u09BF\u09AC\u09B0\u09A3" },
    quantity: { en: "Qty", bn: "\u09AA\u09B0\u09BF\u09AE\u09BE\u09A3" },
    quantityFull: { en: "Quantity", bn: "\u09AA\u09B0\u09BF\u09AE\u09BE\u09A3" },
    unit: { en: "Unit", bn: "\u098F\u0995\u0995" },
    unitPrice: { en: "Unit Price", bn: "\u098F\u0995\u0995 \u09AE\u09C2\u09B2\u09CD\u09AF" },
    discount: { en: "Discount", bn: "\u099B\u09BE\u09A1\u09BC" },
    lineTotal: { en: "Amount", bn: "\u09AE\u09CB\u099F" },
    // Totals
    subtotal: { en: "Subtotal", bn: "\u0989\u09AA\u09AE\u09CB\u099F" },
    tax: { en: "VAT / Tax", bn: "\u09AD\u09CD\u09AF\u09BE\u099F / \u0995\u09B0" },
    grandTotal: { en: "Grand Total", bn: "\u09B8\u09B0\u09CD\u09AC\u09AE\u09CB\u099F" },
    totalAmount: { en: "Total Amount", bn: "\u09AE\u09CB\u099F \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3" },
    invoiceTotal: { en: "Invoice Total", bn: "\u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8\u09C7\u09B0 \u09AE\u09CB\u099F" },
    previousPayments: { en: "Previous Payments", bn: "\u09AA\u09C2\u09B0\u09CD\u09AC\u09C7\u09B0 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F" },
    previouslyPaid: { en: "Previously Paid", bn: "\u09AA\u09C2\u09B0\u09CD\u09AC\u09C7 \u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09BF\u09A4" },
    amountPaid: { en: "Amount Paid", bn: "\u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09BF\u09A4" },
    currentPayment: { en: "Current Payment", bn: "\u09AC\u09B0\u09CD\u09A4\u09AE\u09BE\u09A8 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F" },
    cumulativePaid: { en: "Total Paid to Date", bn: "\u09AE\u09CB\u099F \u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09BF\u09A4" },
    outstanding: { en: "Outstanding Balance", bn: "\u09AC\u0995\u09C7\u09AF\u09BC\u09BE" },
    remainingBalance: { en: "Remaining Balance", bn: "\u0985\u09AC\u09B6\u09BF\u09B7\u09CD\u099F \u09AC\u0995\u09C7\u09AF\u09BC\u09BE" },
    amountInWords: { en: "In Words", bn: "\u0995\u09A5\u09BE\u09AF\u09BC" },
    // Payment
    paymentStatus: { en: "Payment Status", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u0985\u09AC\u09B8\u09CD\u09A5\u09BE" },
    paymentMethod: { en: "Payment Method", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09AA\u09A6\u09CD\u09A7\u09A4\u09BF" },
    transactionId: { en: "Transaction ID", bn: "\u099F\u09CD\u09B0\u09BE\u09A8\u099C\u09C7\u0995\u09B6\u09A8 \u0986\u0987\u09A1\u09BF" },
    reference: { en: "Reference", bn: "\u09B0\u09C7\u09AB\u09BE\u09B0\u09C7\u09A8\u09CD\u09B8" },
    accountHolder: { en: "Account Name", bn: "\u0985\u09CD\u09AF\u09BE\u0995\u09BE\u0989\u09A8\u09CD\u099F\u09C7\u09B0 \u09A8\u09BE\u09AE" },
    bankName: { en: "Bank", bn: "\u09AC\u09CD\u09AF\u09BE\u0982\u0995" },
    branch: { en: "Branch", bn: "\u09B6\u09BE\u0996\u09BE" },
    accountNumber: { en: "Account No.", bn: "\u0985\u09CD\u09AF\u09BE\u0995\u09BE\u0989\u09A8\u09CD\u099F \u09A8\u0982" },
    accountType: { en: "Account Type", bn: "\u0985\u09CD\u09AF\u09BE\u0995\u09BE\u0989\u09A8\u09CD\u099F\u09C7\u09B0 \u09A7\u09B0\u09A8" },
    routingNumber: { en: "Routing No.", bn: "\u09B0\u09BE\u0989\u099F\u09BF\u0982 \u09A8\u0982" },
    mobileNumber: { en: "Number", bn: "\u09A8\u09AE\u09CD\u09AC\u09B0" },
    paymentReceived: { en: "Payment Received", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u0997\u09C3\u09B9\u09C0\u09A4" },
    partialPaymentReceived: { en: "Partial Payment Received", bn: "\u0986\u0982\u09B6\u09BF\u0995 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u0997\u09C3\u09B9\u09C0\u09A4" },
    fullPaymentReceived: { en: "Full Payment Received", bn: "\u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u0997\u09C3\u09B9\u09C0\u09A4" },
    amountReceived: { en: "Amount Received", bn: "\u0997\u09C3\u09B9\u09C0\u09A4 \u0985\u09B0\u09CD\u09A5" },
    amount: { en: "Amount", bn: "\u0985\u09B0\u09CD\u09A5\u09C7\u09B0 \u09AA\u09B0\u09BF\u09AE\u09BE\u09A3" },
    date: { en: "Date", bn: "\u09A4\u09BE\u09B0\u09BF\u0996" },
    paymentDetails: { en: "Payment Details", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AC\u09BF\u09AC\u09B0\u09A3" },
    paymentSummary: { en: "Payment Summary", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09B9\u09BF\u09B8\u09BE\u09AC" },
    balanceDue: { en: "Balance Due", bn: "\u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09AF\u09CB\u0997\u09CD\u09AF \u09AC\u0995\u09C7\u09AF\u09BC\u09BE" },
    receiptRef: { en: "Receipt", bn: "\u09B0\u09B8\u09BF\u09A6" },
    void: { en: "Void", bn: "\u09AC\u09BE\u09A4\u09BF\u09B2\u0995\u09C3\u09A4" },
    voidNote: { en: "This receipt is void because the payment was reversed.", bn: "\u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u099F\u09BF \u09AA\u09CD\u09B0\u09A4\u09CD\u09AF\u09BE\u09B9\u09BE\u09B0 \u0995\u09B0\u09BE\u09AF\u09BC \u098F\u0987 \u09B0\u09B8\u09BF\u09A6\u099F\u09BF \u09AC\u09BE\u09A4\u09BF\u09B2\u0964" },
    confirmationNote: { en: "This receipt confirms that the payment above has been received with thanks.", bn: "\u0989\u09AA\u09B0\u09CB\u0995\u09CD\u09A4 \u0985\u09B0\u09CD\u09A5 \u09B8\u09A7\u09A8\u09CD\u09AF\u09AC\u09BE\u09A6\u09C7 \u0997\u09CD\u09B0\u09B9\u09A3 \u0995\u09B0\u09BE \u09B9\u09AF\u09BC\u09C7\u099B\u09C7 \u09AE\u09B0\u09CD\u09AE\u09C7 \u098F\u0987 \u09B0\u09B8\u09BF\u09A6 \u09AA\u09CD\u09B0\u09A6\u09BE\u09A8 \u0995\u09B0\u09BE \u09B9\u09B2\u09CB\u0964" },
    // Status
    status: { en: "Status", bn: "\u0985\u09AC\u09B8\u09CD\u09A5\u09BE" },
    draft: { en: "Draft", bn: "\u0996\u09B8\u09A1\u09BC\u09BE" },
    sent: { en: "Sent", bn: "\u09AA\u09CD\u09B0\u09C7\u09B0\u09BF\u09A4" },
    approved: { en: "Approved", bn: "\u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4" },
    rejected: { en: "Rejected", bn: "\u09AA\u09CD\u09B0\u09A4\u09CD\u09AF\u09BE\u0996\u09CD\u09AF\u09BE\u09A4" },
    expired: { en: "Expired", bn: "\u09AE\u09C7\u09AF\u09BC\u09BE\u09A6\u09CB\u09A4\u09CD\u09A4\u09C0\u09B0\u09CD\u09A3" },
    converted: { en: "Converted", bn: "\u09B0\u09C2\u09AA\u09BE\u09A8\u09CD\u09A4\u09B0\u09BF\u09A4" },
    partiallyPaid: { en: "Partially Paid", bn: "\u0986\u0982\u09B6\u09BF\u0995 \u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09BF\u09A4" },
    paid: { en: "Paid", bn: "\u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09BF\u09A4" },
    unpaid: { en: "Unpaid", bn: "\u0985\u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09BF\u09A4" },
    overdue: { en: "Overdue", bn: "\u09AE\u09C7\u09AF\u09BC\u09BE\u09A6\u09CB\u09A4\u09CD\u09A4\u09C0\u09B0\u09CD\u09A3 \u09AC\u0995\u09C7\u09AF\u09BC\u09BE" },
    cancelled: { en: "Cancelled", bn: "\u09AC\u09BE\u09A4\u09BF\u09B2" },
    // Footer / misc
    page: { en: "Page", bn: "\u09AA\u09C3\u09B7\u09CD\u09A0\u09BE" },
    of: { en: "of", bn: "/" },
    continued: { en: "continued", bn: "\u099A\u09B2\u09AE\u09BE\u09A8" },
    authorizedSignature: { en: "Authorized Signature", bn: "\u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4 \u09B8\u09CD\u09AC\u09BE\u0995\u09CD\u09B7\u09B0" },
    thankYou: { en: "Thank you for your business.", bn: "\u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u099C \u0995\u09B0\u09A4\u09C7 \u09AA\u09C7\u09B0\u09C7 \u0986\u09AE\u09B0\u09BE \u0986\u09A8\u09A8\u09CD\u09A6\u09BF\u09A4\u0964" }
  };
  var UNIT_BN = {
    video: "\u09AD\u09BF\u09A1\u09BF\u0993",
    project: "\u09AA\u09CD\u09B0\u099C\u09C7\u0995\u09CD\u099F",
    design: "\u09A1\u09BF\u099C\u09BE\u0987\u09A8",
    post: "\u09AA\u09CB\u09B8\u09CD\u099F",
    hour: "\u0998\u09A3\u09CD\u099F\u09BE",
    day: "\u09A6\u09BF\u09A8",
    month: "\u09AE\u09BE\u09B8",
    minute: "\u09AE\u09BF\u09A8\u09BF\u099F",
    item: "\u0986\u0987\u099F\u09C7\u09AE",
    package: "\u09AA\u09CD\u09AF\u09BE\u0995\u09C7\u099C"
  };
  function unitLabel(unit, lang) {
    if (lang !== "bn" || !unit) return unit || "";
    return UNIT_BN[String(unit).trim().toLowerCase()] || unit;
  }
  function t(key, lang = "en") {
    const entry = DICT[key];
    if (!entry) return key;
    return entry[lang] || entry.en;
  }
  var BN_DIGITS = ["\u09E6", "\u09E7", "\u09E8", "\u09E9", "\u09EA", "\u09EB", "\u09EC", "\u09ED", "\u09EE", "\u09EF"];
  function toBanglaDigits(str) {
    return String(str).replace(/[0-9]/g, (d) => BN_DIGITS[d]);
  }
  function digits(str, opts = {}) {
    return opts.lang === "bn" && opts.bnNumerals !== "en" ? toBanglaDigits(str) : String(str);
  }
  function group(intStr, grouping) {
    if (intStr.length <= 3) return intStr;
    if (grouping === "indian") {
      const last3 = intStr.slice(-3);
      const rest = intStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
      return `${rest},${last3}`;
    }
    return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function formatMoney(minor, opts = {}) {
    const currency = opts.currency || "BDT";
    const cur = CURRENCIES[currency] || { symbol: currency, grouping: "western" };
    const n = Math.round(Number(minor) || 0);
    const neg = n < 0;
    const abs = Math.abs(n);
    const intPart = group(String(Math.floor(abs / 100)), cur.grouping);
    const frac = String(abs % 100).padStart(2, "0");
    const body = `${intPart}.${frac}`;
    const sym = opts.symbol === false ? "" : `${cur.symbol}\xA0`;
    return digits(`${neg ? "\u2212" : ""}${sym}${body}`, opts);
  }
  function formatNumber(value, opts = {}) {
    const n = Number(value) || 0;
    const [i, f] = String(Math.round(n * 1e3) / 1e3).split(".");
    const out = group(i.replace("-", ""), "western");
    return digits(`${n < 0 ? "\u2212" : ""}${out}${f ? "." + f : ""}`, opts);
  }
  var MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  var MONTHS_EN_SHORT = MONTHS_EN.map((m) => m.slice(0, 3));
  var MONTHS_BN = ["\u099C\u09BE\u09A8\u09C1\u09AF\u09BC\u09BE\u09B0\u09BF", "\u09AB\u09C7\u09AC\u09CD\u09B0\u09C1\u09AF\u09BC\u09BE\u09B0\u09BF", "\u09AE\u09BE\u09B0\u09CD\u099A", "\u098F\u09AA\u09CD\u09B0\u09BF\u09B2", "\u09AE\u09C7", "\u099C\u09C1\u09A8", "\u099C\u09C1\u09B2\u09BE\u0987", "\u0986\u0997\u09B8\u09CD\u099F", "\u09B8\u09C7\u09AA\u09CD\u099F\u09C7\u09AE\u09CD\u09AC\u09B0", "\u0985\u0995\u09CD\u099F\u09CB\u09AC\u09B0", "\u09A8\u09AD\u09C7\u09AE\u09CD\u09AC\u09B0", "\u09A1\u09BF\u09B8\u09C7\u09AE\u09CD\u09AC\u09B0"];
  function parseISODate(iso) {
    if (!iso) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3] };
  }
  function todayISO(date2 = /* @__PURE__ */ new Date()) {
    const y = date2.getFullYear();
    const m = String(date2.getMonth() + 1).padStart(2, "0");
    const d = String(date2.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  function addDaysISO(iso, days) {
    const p = parseISODate(iso);
    if (!p) return "";
    const dt = new Date(p.y, p.m - 1, p.d + Number(days || 0));
    return todayISO(dt);
  }
  function formatDate(iso, opts = {}) {
    const p = parseISODate(iso);
    if (!p) return "";
    const lang = opts.lang || "en";
    const fmt = opts.format || "DD MMM YYYY";
    const dd = String(p.d).padStart(2, "0");
    const mm = String(p.m).padStart(2, "0");
    let out;
    if (fmt === "DD/MM/YYYY") out = `${dd}/${mm}/${p.y}`;
    else if (fmt === "YYYY-MM-DD") out = `${p.y}-${mm}-${dd}`;
    else if (lang === "bn") out = `${dd} ${MONTHS_BN[p.m - 1]} ${p.y}`;
    else out = `${dd} ${(opts.longMonth ? MONTHS_EN : MONTHS_EN_SHORT)[p.m - 1]} ${p.y}`;
    return digits(out, opts);
  }
  function timeAgo(isoDateTime) {
    const then = new Date(isoDateTime).getTime();
    if (!then) return "";
    const s = Math.max(0, Math.round((Date.now() - then) / 1e3));
    if (s < 60) return "just now";
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    if (d < 30) return `${d} d ago`;
    return formatDate(todayISO(new Date(then)));
  }
  var LS_LANG = "bds.lastLanguage";
  function getLastLanguage(fallback = "en") {
    try {
      return localStorage.getItem(LS_LANG) || fallback;
    } catch (_) {
      return fallback;
    }
  }
  function setLastLanguage(lang) {
    try {
      localStorage.setItem(LS_LANG, lang);
    } catch (_) {
    }
  }

  // js/calculations.js
  function toMinor(value) {
    if (value === null || value === void 0 || value === "") return 0;
    if (typeof value === "number") return Math.round(value * 100);
    const cleaned = String(value).replace(/[০-৯]/g, (d) => "\u09E6\u09E7\u09E8\u09E9\u09EA\u09EB\u09EC\u09ED\u09EE\u09EF".indexOf(d)).replace(/[^0-9.\-]/g, "");
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
  }
  function fromMinor(minor) {
    const n = Math.round(Number(minor) || 0);
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  }
  function toQty(value) {
    const n = parseFloat(String(value ?? "").replace(/[০-৯]/g, (d) => "\u09E6\u09E7\u09E8\u09E9\u09EA\u09EB\u09EC\u09ED\u09EE\u09EF".indexOf(d)).replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  function discountAmount(base, discount) {
    if (!discount || !discount.value) return 0;
    let d = 0;
    if (discount.type === "percent") {
      const pct = Math.min(Math.max(Number(discount.value) || 0, 0), 100);
      d = Math.round(base * pct / 100);
    } else {
      d = Math.max(Math.round(Number(discount.value) || 0), 0);
    }
    return Math.min(d, Math.max(base, 0));
  }
  function lineTotals(item) {
    const qty = toQty(item.quantity);
    const gross = Math.round(qty * (Number(item.unitPrice) || 0));
    const disc = discountAmount(gross, item.discount);
    return { gross, discount: disc, total: gross - disc };
  }
  function documentTotals(doc) {
    const items = doc.items || [];
    let subtotal = 0;
    let lineDiscounts = 0;
    for (const it of items) {
      const lt = lineTotals(it);
      subtotal += lt.gross;
      lineDiscounts += lt.discount;
    }
    const afterLines = subtotal - lineDiscounts;
    const docDiscount = discountAmount(afterLines, doc.discount);
    const taxable = afterLines - docDiscount;
    const taxRate = doc.tax && doc.tax.enabled ? Math.max(Number(doc.tax.rate) || 0, 0) : 0;
    const tax = Math.round(taxable * taxRate / 100);
    const total = taxable + tax;
    return {
      subtotal,
      lineDiscounts,
      docDiscount,
      discountTotal: lineDiscounts + docDiscount,
      taxable,
      taxRate,
      tax,
      total
    };
  }
  function paidAmount(payments) {
    return (payments || []).filter((p) => !p.reversed).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  }

  // js/status.js
  var QUOTATION_STATUSES = ["draft", "sent", "approved", "rejected", "expired", "converted"];
  var INVOICE_STATUSES = ["draft", "unpaid", "sent", "partiallyPaid", "paid", "overdue", "cancelled"];
  var STATUS_LABEL = {
    draft: "Draft",
    sent: "Sent",
    approved: "Approved",
    rejected: "Rejected",
    expired: "Expired",
    converted: "Converted",
    unpaid: "Unpaid",
    partiallyPaid: "Partially Paid",
    paid: "Paid",
    overdue: "Overdue",
    cancelled: "Cancelled",
    issued: "Issued",
    void: "Void"
  };
  var STATUS_TONE = {
    draft: "",
    sent: "info",
    approved: "success",
    rejected: "error",
    expired: "warning",
    converted: "primary",
    unpaid: "warning",
    partiallyPaid: "warning",
    paid: "success",
    overdue: "error",
    cancelled: "",
    issued: "info",
    void: "error"
  };
  function quotationStatus(q, today = todayISO()) {
    const s = q.status || "draft";
    if (s === "sent" && q.validUntil && q.validUntil < today) return "expired";
    return s;
  }
  function invoiceStatus(inv, payments = [], today = todayISO()) {
    const s = inv.status || "draft";
    if (s === "draft" || s === "cancelled") return s;
    const total = documentTotals(inv).total;
    const paid = paidAmount(payments);
    if (total > 0 && paid >= total) return "paid";
    if (inv.dueDate && inv.dueDate < today) return "overdue";
    if (paid > 0) return "partiallyPaid";
    return s === "sent" ? "sent" : "unpaid";
  }
  function invoiceSummary(inv, payments = []) {
    const total = documentTotals(inv).total;
    const paid = paidAmount(payments);
    return { total, paid, outstanding: total - paid, status: invoiceStatus(inv, payments) };
  }

  // js/modules/dashboard.js
  var TYPE_ROUTE = { quotation: "quotations", invoice: "invoices", receipt: "receipts" };
  var TYPE_LABEL = { quotation: "Quotation", invoice: "Invoice", receipt: "Receipt" };
  function computeStats(documents, payments, today = todayISO()) {
    const live = documents.filter((d) => !d.archived);
    const quotations = live.filter((d) => d.type === "quotation");
    const invoices = live.filter((d) => d.type === "invoice");
    const byInvoice = /* @__PURE__ */ new Map();
    for (const p of payments) {
      if (!byInvoice.has(p.invoiceId)) byInvoice.set(p.invoiceId, []);
      byInvoice.get(p.invoiceId).push(p);
    }
    const month = today.slice(0, 7);
    const out = {
      quotations: quotations.length,
      openQuotations: quotations.filter((q) => quotationStatus(q, today) === "sent").length,
      invoices: invoices.filter((i) => i.status !== "draft" && i.status !== "cancelled").length,
      draftInvoices: invoices.filter((i) => i.status === "draft").length,
      paid: 0,
      unpaid: 0,
      partial: 0,
      overdue: 0,
      outstanding: {},
      // by currency, minor units
      receivedThisMonth: {},
      // by currency, minor units
      paymentsThisMonth: 0
    };
    for (const inv of invoices) {
      if (inv.status === "draft" || inv.status === "cancelled") continue;
      const s = invoiceSummary(inv, byInvoice.get(inv.id) || []);
      if (s.status === "paid") out.paid++;
      else if (s.paid > 0) out.partial++;
      else out.unpaid++;
      if (s.status === "overdue") out.overdue++;
      if (s.outstanding > 0) {
        const cur = inv.currency || "BDT";
        out.outstanding[cur] = (out.outstanding[cur] || 0) + s.outstanding;
      }
    }
    const currencyOf = new Map(invoices.map((i) => [i.id, i.currency || "BDT"]));
    for (const p of payments) {
      if (p.reversed || !(p.date || "").startsWith(month)) continue;
      const cur = p.currency || currencyOf.get(p.invoiceId) || "BDT";
      out.receivedThisMonth[cur] = (out.receivedThisMonth[cur] || 0) + p.amount;
      out.paymentsThisMonth++;
    }
    return out;
  }
  function attentionItems(documents, payments, { today = todayISO(), lastBackupAt = null, backupDays = 7 } = {}) {
    const items = [];
    const live = documents.filter((d) => !d.archived);
    const byInvoice = /* @__PURE__ */ new Map();
    payments.forEach((p) => {
      if (!byInvoice.has(p.invoiceId)) byInvoice.set(p.invoiceId, []);
      byInvoice.get(p.invoiceId).push(p);
    });
    const days = (a, b) => Math.round((/* @__PURE__ */ new Date(b + "T12:00:00") - /* @__PURE__ */ new Date(a + "T12:00:00")) / 864e5);
    live.filter((d) => d.type === "invoice").forEach((inv) => {
      const s = invoiceSummary(inv, byInvoice.get(inv.id) || []);
      if (s.status === "overdue") {
        const n = days(inv.dueDate, today);
        items.push({ rank: 0 - n / 1e3, tone: "error", text: `${inv.number} is overdue by ${n} day${n === 1 ? "" : "s"}`, sub: `${(inv.client || {}).name || ""} \xB7 ${formatMoney(s.outstanding, { currency: inv.currency })} outstanding`, href: `#/invoices/${inv.id}` });
      } else if (["unpaid", "sent", "partiallyPaid"].includes(s.status) && inv.dueDate && days(today, inv.dueDate) <= 3) {
        const n = days(today, inv.dueDate);
        items.push({ rank: 1, tone: "warning", text: `${inv.number} is due ${n === 0 ? "today" : `in ${n} day${n === 1 ? "" : "s"}`}`, sub: `${(inv.client || {}).name || ""} \xB7 ${formatMoney(s.outstanding, { currency: inv.currency })} outstanding`, href: `#/invoices/${inv.id}` });
      }
    });
    live.filter((d) => d.type === "quotation").forEach((q) => {
      const st = quotationStatus(q, today);
      if (st === "expired") items.push({ rank: 3, tone: "warning", text: `${q.number} expired without an answer`, sub: `${(q.client || {}).name || ""} \xB7 valid until ${formatDate(q.validUntil)}`, href: `#/quotations/${q.id}` });
      else if (st === "sent" && q.validUntil && days(today, q.validUntil) <= 3) items.push({ rank: 2, tone: "info", text: `${q.number} expires ${q.validUntil === today ? "today" : `on ${formatDate(q.validUntil)}`}`, sub: `${(q.client || {}).name || ""} \xB7 waiting for the client's answer`, href: `#/quotations/${q.id}` });
      else if (st === "approved") items.push({ rank: 4, tone: "success", text: `${q.number} is approved and not invoiced yet`, sub: (q.client || {}).name || "", href: `#/quotations/${q.id}` });
    });
    const noReceipt = payments.filter((p) => !p.reversed && !p.receiptId);
    if (noReceipt.length) items.push({ rank: 5, tone: "info", text: `${noReceipt.length} payment${noReceipt.length === 1 ? " has" : "s have"} no receipt yet`, sub: noReceipt.slice(0, 3).map((p) => `${p.id} (${p.invoiceNumber || ""})`).join(", "), href: "#/payments" });
    const backupAge = lastBackupAt ? days(lastBackupAt.slice(0, 10), today) : null;
    if (live.length && (backupAge === null || backupAge > backupDays)) items.push({ rank: 6, tone: "warning", text: backupAge === null ? "No backup made yet" : `Last backup was ${backupAge} days ago`, sub: "Download a backup and keep it in Google Drive or OneDrive", href: "#/backup" });
    return items.sort((a, b) => a.rank - b.rank);
  }
  function docStatus(d, paymentsByInvoice) {
    if (d.type === "quotation") return quotationStatus(d);
    if (d.type === "invoice") return invoiceSummary(d, paymentsByInvoice.get(d.id) || []).status;
    return d.status || "issued";
  }
  function docAmount(d) {
    if (d.type === "receipt") return d.amount || 0;
    return documentTotals(d).total;
  }
  function docRow(d, pmap) {
    const st = docStatus(d, pmap);
    return html`<tr>
    <td class="nowrap"><a href="#/${TYPE_ROUTE[d.type]}/${d.id}"><strong>${d.number || "Draft"}</strong></a><div class="small muted">${TYPE_LABEL[d.type]}</div></td>
    <td>${d.client?.name || d.clientName || "\u2014"}<div class="small muted">${d.projectTitle || ""}</div></td>
    <td class="hide-sm nowrap">${formatDate(d.issueDate || d.date)}</td>
    <td class="right num nowrap">${formatMoney(docAmount(d), { currency: d.currency })}</td>
    <td>${badge(STATUS_LABEL[st] || st, STATUS_TONE[st])}</td>
  </tr>`;
  }
  async function render2(view) {
    const [documents, payments, clients, activity, profile, lastBackupAt, prefs] = await Promise.all([
      getAll("documents"),
      getAll("payments"),
      getAll("clients"),
      recentAudit(8),
      getProfile(),
      getSetting("lastBackupAt", null),
      getPreferences()
    ]);
    const stats = computeStats(documents, payments);
    const attention = attentionItems(documents, payments, { lastBackupAt, backupDays: prefs.backupReminderDays });
    const month = todayISO().slice(0, 7);
    const thisMonth = (type) => documents.filter((d) => d.type === type && !d.archived && (d.issueDate || "").startsWith(month) && !["draft", "void", "cancelled"].includes(d.status)).length;
    const received = Object.entries(stats.receivedThisMonth);
    const monthName = (/* @__PURE__ */ new Date()).toLocaleString("en-GB", { month: "long", year: "numeric" });
    const pmap = /* @__PURE__ */ new Map();
    payments.forEach((p) => {
      if (!pmap.has(p.invoiceId)) pmap.set(p.invoiceId, []);
      pmap.get(p.invoiceId).push(p);
    });
    const outstandingEntries = Object.entries(stats.outstanding);
    const outstandingText = outstandingEntries.length ? outstandingEntries.map(([cur, v]) => formatMoney(v, { currency: cur })).join(" + ") : formatMoney(0, { currency: "BDT" });
    const recentDocs = documents.filter((d) => !d.archived).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).slice(0, 6);
    const recentClients = clients.filter((c) => !c.archived).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || "")).slice(0, 5);
    const hour = (/* @__PURE__ */ new Date()).getHours();
    const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const firstName = (profile.fullName || "").split(" ")[0];
    mount(view, html`
    <div class="page-head welcome">
      <div>
        <h1>${greet}${firstName ? ", " + firstName : ""}</h1>
        <p>Here is where your documents and payments stand today.</p>
      </div>
      <div style="min-width:280px;flex:0 1 360px">${searchBox({ placeholder: "Search documents by number, client or project" })}</div>
    </div>

    <div id="search-results"></div>

    <section class="stats" aria-label="Summary">
      <a class="card stat stat-link" href="#/history?type=quotation"><div class="stat-label">Total quotations</div><div class="stat-value">${stats.quotations}</div>${stats.openQuotations ? html`<div class="small muted">${stats.openQuotations} awaiting reply</div>` : ""}</a>
      <a class="card stat stat-link" href="#/history?type=invoice"><div class="stat-label">Total invoices</div><div class="stat-value">${stats.invoices}</div>${stats.draftInvoices ? html`<div class="small muted">+ ${stats.draftInvoices} draft</div>` : ""}</a>
      <a class="card stat stat-link" href="#/history?type=invoice&status=paid"><div class="stat-label"><span class="dot" style="background:var(--c-success)"></span>Paid</div><div class="stat-value">${stats.paid}</div></a>
      <a class="card stat stat-link" href="#/invoices"><div class="stat-label"><span class="dot" style="background:var(--c-error)"></span>Unpaid</div><div class="stat-value">${stats.unpaid}</div>${stats.overdue ? html`<div class="small" style="color:var(--c-error)">${stats.overdue} overdue</div>` : ""}</a>
      <a class="card stat stat-link" href="#/history?type=invoice&status=partiallyPaid"><div class="stat-label"><span class="dot" style="background:var(--c-warning)"></span>Partially paid</div><div class="stat-value">${stats.partial}</div></a>
      <a class="card stat stat-accent stat-link" href="#/invoices"><div class="stat-label">Total outstanding</div><div class="stat-value" style="font-size:20px">${outstandingText}</div></a>
    </section>

    <section class="quick" aria-label="Quick create">
      ${[
      ["#/quotations/new", "quotation", "Create Quotation"],
      ["#/invoices/new", "invoice", "Create Invoice"],
      ["#/payments/new", "payment", "Record Payment"],
      ["#/payments/receipt", "receipt", "Generate Receipt"],
      ["#/clients/new", "clients", "Add Client"],
      ["#/services/new", "services", "Add Service"]
    ].map(([href, ic, label]) => html`<a class="quick-btn" href="${href}"><span class="qi">${icon(ic)}</span>${label}</a>`)}
    </section>

    <div class="dash-cols">
      <div class="stack">
      <section class="card" id="attention">
        <div class="card-head"><h2>Needs attention</h2>${attention.length ? html`<span class="badge">${attention.length}</span>` : ""}</div>
        ${attention.length ? html`<ul class="attention">${attention.slice(0, 8).map((a) => html`<li><a href="${a.href}"><span class="att-dot tone-${a.tone}"></span><span><strong>${a.text}</strong><span class="small muted">${a.sub}</span></span>${icon("chevronRight")}</a></li>`)}</ul>` : html`<div class="mini-empty">${icon("checkCircle")} Nothing needs your attention right now.</div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>Recent documents</h2><a class="btn btn-ghost btn-sm" href="#/history">View all ${icon("arrowRight")}</a></div>
        ${recentDocs.length ? html`<div class="table-wrap"><table class="table"><thead><tr><th>Number</th><th>Client</th><th class="hide-sm">Date</th><th class="right">Amount</th><th>Status</th></tr></thead>
              <tbody>${recentDocs.map((d) => docRow(d, pmap))}</tbody></table></div>` : emptyState({ iconName: "quotation", title: "No documents yet", text: "Your quotations, invoices and receipts will appear here as soon as you create them.", action: html`<a class="btn btn-primary" href="#/quotations/new">${icon("plus")} Create your first quotation</a>` })}
      </section>
      </div>
      <div class="stack">
        <section class="card">
          <div class="card-head"><h2>${monthName}</h2></div>
          <div class="card-body month-box">
            <div><div class="muted small">Payments received</div><div class="month-value">${received.length ? received.map(([c, v]) => formatMoney(v, { currency: c })).join(" + ") : formatMoney(0, { currency: "BDT" })}</div><div class="small muted">${stats.paymentsThisMonth} payment${stats.paymentsThisMonth === 1 ? "" : "s"}</div></div>
            <div class="month-row"><span>Quotations sent</span><strong>${thisMonth("quotation")}</strong></div>
            <div class="month-row"><span>Invoices issued</span><strong>${thisMonth("invoice")}</strong></div>
            <div class="month-row"><span>Receipts issued</span><strong>${thisMonth("receipt")}</strong></div>
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h2>Recent clients</h2><a class="btn btn-ghost btn-sm" href="#/clients">All clients</a></div>
          ${recentClients.length ? html`<ul class="activity">${recentClients.map((c) => html`<li><div><a href="#/clients/${c.id}"><strong>${c.name}</strong></a><div class="small muted">${c.contactPerson || c.email || c.phone || ""}</div></div><span class="when">${c.id}</span></li>`)}</ul>` : html`<div class="mini-empty">No clients yet. <a href="#/clients/new">Add a client</a></div>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>Recent activity</h2></div>
          ${activity.length ? html`<ul class="activity">${activity.map((a) => html`<li><span>${a.label || a.action}</span><span class="when">${timeAgo(a.at)}</span></li>`)}</ul>` : html`<div class="mini-empty">Nothing yet. Changes you make will be listed here.</div>`}
        </section>
      </div>
    </div>
  `);
    const results = view.querySelector("#search-results");
    const input = view.querySelector("input[type=search]");
    const doSearch = debounce(() => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        results.innerHTML = "";
        return;
      }
      const hits = documents.filter((d) => [d.number, d.client?.name, d.clientName, d.projectTitle, d.clientId].filter(Boolean).join(" ").toLowerCase().includes(q)).slice(0, 10);
      mount(results, html`<section class="card" style="margin-bottom:24px">
      <div class="card-head"><h2>Search results</h2><span class="muted small">${hits.length} found</span></div>
      ${hits.length ? html`<div class="table-wrap"><table class="table"><tbody>${hits.map((d) => docRow(d, pmap))}</tbody></table></div>` : html`<div class="mini-empty">No documents match “${input.value}”.</div>`}
      <div class="card-foot"><a class="btn btn-ghost btn-sm" href="#/history?q=${encodeURIComponent(input.value.trim())}">Search with filters in Document History ${icon("arrowRight")}</a></div>
    </section>`);
    }, 200);
    input.addEventListener("input", doSearch);
  }

  // js/modules/settings/profile.js
  var profile_exports = {};
  __export(profile_exports, {
    PROFILE_SCHEMA: () => PROFILE_SCHEMA,
    bindImageFields: () => bindImageFields,
    render: () => render3,
    trimAll: () => trimAll
  });

  // js/validation.js
  var rules = {
    required: (label = "This field") => (v) => String(v ?? "").trim() ? "" : `${label} is required.`,
    email: () => (v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v).trim()) ? "" : "Enter a valid email address.",
    phone: () => (v) => !v || /^[+]?[0-9০-৯\s\-()]{6,20}$/.test(String(v).trim()) ? "" : "Enter a valid phone number.",
    url: () => (v) => !v || /^(https?:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(String(v).trim()) ? "" : "Enter a valid website address.",
    hexColor: () => (v) => /^#[0-9a-f]{6}$/i.test(String(v || "")) ? "" : "Use a colour like #6D55A5.",
    range: (min, max, label = "Value") => (v) => {
      const n = Number(v);
      return Number.isFinite(n) && n >= min && n <= max ? "" : `${label} must be between ${min} and ${max}.`;
    },
    maxLength: (n) => (v) => String(v ?? "").length <= n ? "" : `Use ${n} characters or fewer.`,
    prefix: () => (v) => /^[A-Za-z0-9]{1,10}$/.test(String(v || "")) ? "" : "Use 1\u201310 letters or numbers, no spaces.",
    numberFormat: () => (v) => String(v || "").includes("{SEQ}") ? "" : "The format must include {SEQ}."
  };
  function validateForm(form, schema) {
    let firstBad = null;
    for (const [name, fieldRules] of Object.entries(schema)) {
      const input = form.elements[name];
      if (!input) continue;
      const value = input.type === "checkbox" ? input.checked : input.value;
      let msg = "";
      for (const rule of fieldRules) {
        msg = rule(value);
        if (msg) break;
      }
      setFieldError(input, msg);
      if (msg && !firstBad) firstBad = input;
    }
    if (firstBad) firstBad.focus();
    return !firstBad;
  }
  function setFieldError(input, msg) {
    const field = input.closest(".field");
    if (!field) return;
    field.classList.toggle("has-error", !!msg);
    let el2 = field.querySelector(".error-text");
    if (!el2) {
      el2 = document.createElement("div");
      el2.className = "error-text";
      field.appendChild(el2);
    }
    el2.textContent = msg || "";
    input.setAttribute("aria-invalid", msg ? "true" : "false");
  }
  function safeFileName(...parts) {
    return parts.filter(Boolean).join("-").normalize("NFC").replace(/[\\/:*?"<>|#%&{}$!'`@=+^~\[\];,]/g, " ").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 120) || "document";
  }

  // js/modules/settings/profile.js
  var PROFILE_SCHEMA = {
    fullName: [rules.required("Full name")],
    brandName: [rules.required("Brand name")],
    email: [rules.email()],
    phone: [rules.phone()],
    whatsapp: [rules.phone()],
    website: [rules.url()]
  };
  function bindImageFields(root, images, onChange2) {
    root.querySelectorAll("[data-image-field]").forEach((wrap2) => {
      const name = wrap2.dataset.imageField;
      const input = wrap2.querySelector("[data-image-input]");
      const preview = wrap2.querySelector("[data-image-preview]");
      const removeBtn = wrap2.querySelector("[data-image-remove]");
      const show = () => {
        preview.innerHTML = "";
        if (images[name]) {
          const img = new Image();
          img.src = images[name];
          img.alt = "";
          preview.appendChild(img);
        } else preview.textContent = "No image";
        removeBtn.hidden = !images[name];
      };
      input.addEventListener("change", async () => {
        try {
          images[name] = await readImageFile(input.files[0], name === "signature" ? 600 : 800);
          show();
          onChange2 && onChange2();
        } catch (e) {
          toast(e.message, "error");
        }
        input.value = "";
      });
      removeBtn.addEventListener("click", () => {
        images[name] = null;
        show();
        onChange2 && onChange2();
      });
    });
  }
  async function render3(el2, ctx) {
    const p = await getProfile();
    const images = { logo: p.logo, signature: p.signature };
    mount(el2, html`
  <form class="card" id="profile-form" novalidate>
    <div class="card-body">
      <div class="form-section">
        <h3>Identity</h3>
        <p class="section-desc">Shown in the header of every new quotation, invoice and receipt.</p>
        <div class="form-grid">
          ${textField({ name: "fullName", label: "Full name", value: p.fullName, required: true })}
          ${textField({ name: "brandName", label: "Brand name", value: p.brandName, required: true })}
          ${textField({ name: "title", label: "Professional title", value: p.title, cls: "span-2", hint: "For example: Video Editor | Social Media Content Strategist" })}
          ${textArea({ name: "description", label: "Business description", value: p.description, cls: "span-2", rows: 2, hint: "A short line about your work. Optional." })}
        </div>
      </div>
      <div class="form-section">
        <h3>Contact information</h3>
        <p class="section-desc">Choose which of these appear on each document type in Design & Branding.</p>
        <div class="form-grid">
          ${textField({ name: "email", label: "Email", type: "email", value: p.email })}
          ${textField({ name: "phone", label: "Phone", type: "tel", value: p.phone })}
          ${textField({ name: "whatsapp", label: "WhatsApp", type: "tel", value: p.whatsapp })}
          ${textField({ name: "website", label: "Website", value: p.website, placeholder: "www.example.com" })}
          ${textArea({ name: "address", label: "Business address", value: p.address, cls: "span-2", rows: 2 })}
        </div>
      </div>
      <div class="form-section">
        <h3>Logo and signature</h3>
        <p class="section-desc">Images are stored only in this browser. PNG with a transparent background looks best.</p>
        <div class="form-grid">
          ${imageField({ name: "logo", label: "Profile logo", value: p.logo, hint: "Square or wide logo, at least 300 px." })}
          ${imageField({ name: "signature", label: "Signature image (optional)", value: p.signature, wide: true, hint: "Signature on a white or transparent background." })}
          ${textField({ name: "signatureName", label: "Name under signature", value: p.signatureName })}
        </div>
      </div>
    </div>
    <div class="card-foot">
      <button type="button" class="btn" data-reset>Discard changes</button>
      <button type="submit" class="btn btn-primary">Save profile</button>
    </div>
  </form>`);
    const form = el2.querySelector("#profile-form");
    form.addEventListener("input", () => ctx.markDirty());
    bindImageFields(form, images, () => ctx.markDirty());
    form.querySelector("[data-reset]").addEventListener("click", () => {
      ctx.markClean();
      render3(el2, ctx);
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!validateForm(form, PROFILE_SCHEMA)) {
        toast("Please fix the highlighted fields.", "warning");
        return;
      }
      const data = formData(form);
      const next = { ...p, ...trimAll(data), logo: images.logo, signature: images.signature };
      await saveProfile(next);
      ctx.markClean();
      toast("Business profile saved.");
    });
  }
  function trimAll(obj) {
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, typeof v === "string" ? v.trim() : v]));
  }

  // js/modules/settings/payment-methods.js
  var payment_methods_exports = {};
  __export(payment_methods_exports, {
    methodSummary: () => methodSummary,
    render: () => render4
  });
  function methodSummary(m) {
    if (m.type === "bank") return [m.bankName, m.branch, m.accountNumber && `A/C ${mask(m.accountNumber)}`].filter(Boolean).join(" \xB7 ");
    if (m.type === "custom") return [m.methodName, m.accountNumber && mask(m.accountNumber)].filter(Boolean).join(" \xB7 ");
    return [m.mobileNumber && mask(m.mobileNumber), m.walletType].filter(Boolean).join(" \xB7 ");
  }
  function mask(s) {
    const str = String(s);
    return str.length > 4 ? "\u2022\u2022\u2022\u2022 " + str.slice(-4) : str;
  }
  function fieldFor(key, m) {
    const label = PAYMENT_FIELD_LABELS[key];
    if (key === "instructions") return textArea({ name: key, label, value: m[key], cls: "span-2", rows: 3, hint: "Shown under this method on documents, e.g. \u201CUse the invoice number as reference.\u201D Bangla text is fine." });
    if (key === "accountType") return selectField({ name: key, label, value: m[key], options: ["Savings", "Current", "Business", "Other"].map((v) => ({ value: v, label: v })) });
    if (key === "walletType") return segmented({ name: key, label, value: m[key], options: { Personal: "Personal", Merchant: "Merchant", Agent: "Agent" } });
    return textField({ name: key, label, value: m[key], required: ["accountHolder", "accountNumber", "mobileNumber", "bankName", "methodName"].includes(key) });
  }
  function schemaFor(type) {
    const s = { label: [rules.required("Display name")] };
    const req2 = { bank: ["accountHolder", "bankName", "accountNumber"], custom: ["methodName"], bkash: ["mobileNumber"], nagad: ["mobileNumber"], rocket: ["mobileNumber"] }[type];
    req2.forEach((k) => {
      s[k] = [rules.required(PAYMENT_FIELD_LABELS[k])];
    });
    if (type !== "bank" && type !== "custom") s.mobileNumber.push(rules.phone());
    return s;
  }
  async function editMethod(method) {
    const m = { ...method };
    const body = html`<form id="pm-form" novalidate>
    <div class="form-grid">
      ${textField({ name: "label", label: "Display name", value: m.label, required: true, hint: "How this method is titled on documents." })}
      <div class="field"><span class="field-label">Type</span><div style="height:38px;display:flex;align-items:center">${badge(PAYMENT_TYPES[m.type].label, "primary")}</div></div>
      ${PAYMENT_FIELDS[m.type].map((k) => fieldFor(k, m))}
    </div>
  </form>`;
    return modal({
      title: method._new ? `Add ${PAYMENT_TYPES[m.type].label}` : `Edit ${m.label}`,
      body,
      size: "lg",
      actions: [{ label: "Cancel", value: null }, { label: "Save method", value: "save", kind: "primary" }],
      onAction: (v, el2) => {
        if (v !== "save") return true;
        const form = el2.querySelector("#pm-form");
        if (!validateForm(form, schemaFor(m.type))) return false;
        Object.assign(m, Object.fromEntries(Object.entries(formData(form)).map(([k, val]) => [k, String(val).trim()])));
        return true;
      }
    }).then((v) => v === "save" ? (delete m._new, m) : null);
  }
  async function render4(el2) {
    let list2 = await getPaymentMethods();
    const draw = () => mount(el2, html`
    <div class="alert" style="margin-bottom:16px">${icon("lock")}<div>Payment details stay private. They are printed on a quotation or invoice only when you select that method for the document.</div></div>
    <section class="card">
      <div class="card-head"><h2>Payment methods</h2><button type="button" class="btn btn-primary btn-sm" data-act="add">${icon("plus")} Add method</button></div>
      ${list2.length ? list2.map((m, i) => html`
        <div class="list-item">
          <span class="method-icon">${m.type === "bank" ? icon("bank") : PAYMENT_TYPES[m.type].short}</span>
          <div class="grow">
            <div class="title">${m.label} ${m.enabled ? "" : badge("Disabled")}</div>
            <div class="small muted">${PAYMENT_TYPES[m.type].label}${methodSummary(m) ? " \xB7 " + methodSummary(m) : ""}</div>
          </div>
          <label class="switch" title="${m.enabled ? "Enabled" : "Disabled"}"><input type="checkbox" data-act="toggle" data-i="${i}" ${m.enabled ? "checked" : ""} aria-label="Enable ${m.label}"><span class="track"></span></label>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="up" data-i="${i}" ${i === 0 ? "disabled" : ""} aria-label="Move up">${icon("chevronUp")}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="down" data-i="${i}" ${i === list2.length - 1 ? "disabled" : ""} aria-label="Move down">${icon("chevronDown")}</button>
          <button type="button" class="btn btn-sm" data-act="edit" data-i="${i}">${icon("edit")} Edit</button>
          <button type="button" class="btn btn-sm btn-danger btn-icon" data-act="delete" data-i="${i}" aria-label="Delete ${m.label}">${icon("trash")}</button>
        </div>`) : emptyState({ iconName: "wallet", title: "No payment methods yet", text: "Add your bank account, bKash, Nagad, Rocket or any other method. You choose which ones to show on each invoice." })}
    </section>`);
    const persist = async (msg) => {
      await savePaymentMethods(list2);
      draw();
      if (msg) toast(msg);
    };
    draw();
    on(el2, "click", "[data-act]", async (e, btn) => {
      const act = btn.dataset.act;
      const i = Number(btn.dataset.i);
      if (act === "add") {
        const type = await pickType();
        if (!type) return;
        const created = await editMethod({ ...newPaymentMethod(type), _new: true });
        if (created) {
          list2.push(created);
          await persist(`${created.label} added.`);
        }
      } else if (act === "edit") {
        const updated = await editMethod(list2[i]);
        if (updated) {
          list2[i] = updated;
          await persist("Payment method saved.");
        }
      } else if (act === "delete") {
        const ok = await confirmDialog({ title: "Delete payment method?", message: `\u201C${list2[i].label}\u201D will be removed from settings. Documents already issued keep the details they were issued with.`, confirmLabel: "Delete", danger: true });
        if (ok) {
          list2.splice(i, 1);
          await persist("Payment method deleted.");
        }
      } else if (act === "up" && i > 0) {
        [list2[i - 1], list2[i]] = [list2[i], list2[i - 1]];
        await persist();
      } else if (act === "down" && i < list2.length - 1) {
        [list2[i + 1], list2[i]] = [list2[i], list2[i + 1]];
        await persist();
      }
    });
    on(el2, "change", "[data-act=toggle]", async (e, input) => {
      const i = Number(input.dataset.i);
      list2[i].enabled = input.checked;
      await persist(`${list2[i].label} ${input.checked ? "enabled" : "disabled"}.`);
    });
  }
  function pickType() {
    return new Promise((resolve) => {
      let chosen = null;
      modal({
        title: "Add a payment method",
        body: html`<div class="stack" style="gap:8px">${Object.entries(PAYMENT_TYPES).map(([k, t2]) => html`
        <button type="button" class="btn" style="justify-content:flex-start;height:52px;gap:12px" data-type="${k}">
          <span class="method-icon" style="width:34px;height:34px;font-size:11px">${k === "bank" ? icon("bank") : t2.short}</span>${t2.label}
        </button>`)}</div>`,
        onOpen: (m) => m.querySelectorAll("[data-type]").forEach((b) => b.addEventListener("click", () => {
          chosen = b.dataset.type;
          m.querySelector("[data-close]").click();
        }))
      }).then(() => resolve(chosen));
    });
  }

  // js/modules/settings/design.js
  var design_exports = {};
  __export(design_exports, {
    render: () => render5
  });

  // js/templates/template-engine.js
  var FONT_LOADS = [
    '400 12px "Inter"',
    '600 12px "Inter"',
    '700 12px "Inter"',
    '400 12px "Noto Sans Bengali"',
    '600 12px "Noto Sans Bengali"',
    '700 12px "Noto Sans Bengali"'
  ];
  var fontsReady = null;
  function ensureFonts() {
    if (!fontsReady) {
      fontsReady = (async () => {
        if (!document.fonts) return;
        try {
          await Promise.all(FONT_LOADS.map((f) => document.fonts.load(f, "\u0985\u0986\u0995\u0995\u09CD\u09B7 Aa1")));
          await document.fonts.ready;
        } catch (_) {
        }
      })();
    }
    return fontsReady;
  }
  function el(tag, cls, htmlStr) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (htmlStr !== void 0) e.innerHTML = htmlStr;
    return e;
  }
  function newPage(tpl, first, host) {
    const page = el("div", `doc-page ${tpl.pageClass || ""}`);
    if (tpl.style) page.setAttribute("style", tpl.style);
    if (tpl.lang) page.setAttribute("lang", tpl.lang);
    const inner = el("div", "doc-inner");
    const header = el("div", "doc-header-slot", tpl.header(first));
    const body = el("div", "doc-body");
    const footer = el("div", "doc-footer-slot", tpl.footer(0, 0));
    inner.append(header, body, footer);
    page.appendChild(inner);
    host.appendChild(page);
    return { page, body, footer };
  }
  var overflows = (body) => body.scrollHeight > body.clientHeight + 0.5;
  function splitParagraph(body, p, text) {
    const words = text.split(/(\s+)/);
    let lo = 0, hi = words.length, best = 0;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      p.textContent = words.slice(0, mid).join("");
      if (overflows(body)) hi = mid - 1;
      else {
        best = mid;
        lo = mid + 1;
      }
    }
    if (best === 0) return [null, text];
    return [words.slice(0, best).join("").trimEnd(), words.slice(best).join("").trimStart()];
  }
  async function paginate(tpl, host) {
    await ensureFonts();
    host.innerHTML = "";
    const pages = [];
    let cur = newPage(tpl, true, host);
    pages.push(cur);
    const isEmpty = () => cur.body.childElementCount === 0;
    const next = () => {
      cur = newPage(tpl, false, host);
      pages.push(cur);
      return cur;
    };
    for (const block of tpl.blocks) {
      if (!block) continue;
      if (block.kind === "html") {
        const node = el("div", `doc-block ${block.cls || ""}`.trim(), block.html);
        cur.body.appendChild(node);
        if (overflows(cur.body) && cur.body.childElementCount > 1) {
          node.remove();
          const prev = block.keepWithPrev && cur.body.childElementCount > 1 ? cur.body.lastElementChild : null;
          if (prev && (prev.classList.contains("doc-section") || prev.classList.contains("doc-block"))) {
            prev.remove();
            next().body.append(prev, node);
          } else next().body.appendChild(node);
        }
      } else if (block.kind === "table") {
        let tablesMade = 0;
        const makeTable = () => {
          const t2 = el("table", block.tableClass || "doc-table");
          if (block.colgroup) t2.innerHTML = block.colgroup;
          const thead = el("thead", "", block.head);
          const tbody2 = el("tbody");
          t2.append(thead, tbody2);
          if (block.title) {
            const wrap2 = el("div", "doc-section doc-table-block");
            wrap2.appendChild(el("div", "doc-section-title", esc(tablesMade ? `${block.title} (${block.contWord || "continued"})` : block.title)));
            wrap2.appendChild(t2);
            cur.body.appendChild(wrap2);
          } else cur.body.appendChild(t2);
          tablesMade++;
          return tbody2;
        };
        const tableBox = (tbody2) => block.title ? tbody2.parentElement.parentElement : tbody2.parentElement;
        let tbody = makeTable();
        let onThisPage = 0;
        for (const rowHtml2 of block.rows) {
          const holder = el("tbody", "", rowHtml2);
          const row = holder.firstElementChild;
          tbody.appendChild(row);
          if (overflows(cur.body)) {
            row.remove();
            if (onThisPage === 0) {
              tableBox(tbody).remove();
              tablesMade--;
              if (!isEmpty()) next();
              tbody = makeTable();
              tbody.appendChild(row);
              onThisPage = 1;
              continue;
            }
            const carry = [row];
            if (block.contLabel) {
              const label = el("div", "doc-table-cont", esc(block.contLabel));
              cur.body.appendChild(label);
              while (overflows(cur.body) && tbody.rows.length > 1) carry.unshift(tbody.lastElementChild), tbody.lastElementChild.remove();
              if (overflows(cur.body)) label.remove();
            }
            next();
            tbody = makeTable();
            carry.forEach((r) => tbody.appendChild(r));
            onThisPage = carry.length;
          } else onThisPage++;
        }
      } else if (block.kind === "text") {
        const queue = (block.paragraphs || []).slice();
        if (!queue.length) continue;
        const cont = `${block.title} (${block.contWord || "continued"})`;
        let anyPlaced = false;
        const openSection = () => {
          const sec = el("div", "doc-section");
          if (block.title) sec.appendChild(el("div", "doc-section-title", esc(anyPlaced ? cont : block.title)));
          cur.body.appendChild(sec);
          return sec;
        };
        let section = openSection();
        let placedHere = 0;
        while (queue.length) {
          const para = queue.shift();
          const p = el("p", "doc-para" + (para.bullet ? " bullet" : ""));
          p.textContent = para.text;
          section.appendChild(p);
          if (!overflows(cur.body)) {
            placedHere++;
            anyPlaced = true;
            continue;
          }
          const [fit, rest] = splitParagraph(cur.body, p, para.text);
          if (fit) {
            p.textContent = fit;
            placedHere++;
            anyPlaced = true;
            if (rest) queue.unshift({ text: rest, bullet: false });
          } else if (placedHere === 0 && cur.body.childElementCount === 1) {
            p.textContent = para.text;
            placedHere++;
            anyPlaced = true;
            continue;
          } else {
            p.remove();
            if (placedHere === 0) section.remove();
            queue.unshift(para);
          }
          if (!queue.length) break;
          next();
          section = openSection();
          placedHere = 0;
        }
      }
    }
    const total = pages.length;
    pages.forEach((p, i) => {
      p.footer.innerHTML = tpl.footer(i + 1, total);
    });
    return pages.map((p) => p.page);
  }
  function toParagraphs(text) {
    return String(text || "").split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).map((l) => {
      const m = /^\s*([-•*])\s+(.*)$/.exec(l);
      return m ? { text: m[2], bullet: true } : { text: l.trim(), bullet: false };
    });
  }
  function showScaled(container, pages, width) {
    container.innerHTML = "";
    pages.forEach((page, i) => {
      const w = page.offsetWidth || 794;
      const h = page.offsetHeight || 1123;
      const scale = width / w;
      const holder = el("div", "page-holder");
      holder.style.width = `${Math.round(w * scale)}px`;
      holder.style.height = `${Math.round(h * scale)}px`;
      page.style.transform = `scale(${scale})`;
      holder.appendChild(page);
      holder.setAttribute("aria-label", `Page ${i + 1} of ${pages.length}`);
      container.appendChild(holder);
    });
  }

  // js/templates/common.js
  function fmtOpts(doc, ctx) {
    return { lang: doc.language, bnNumerals: doc.bnNumerals, currency: doc.currency, format: ctx.prefs?.dateFormat };
  }
  function pageSetup(doc, ctx) {
    const cfg = ctx.template;
    const m = cfg.margins || { top: 16, right: 16, bottom: 16, left: 16 };
    return {
      lang: doc.language === "bn" ? "bn" : "en",
      pageClass: [
        `lang-${doc.language}`,
        `font-${cfg.font}`,
        cfg.pageSize === "Letter" ? "letter" : "",
        `logo-${cfg.logoSize || "medium"}`,
        `body-${cfg.bodySize || "normal"}`,
        `thead-${cfg.tableHead || "accent"}`
      ].join(" "),
      style: `--doc-primary:${cfg.primaryColor};--doc-accent:${cfg.accentColor};--doc-text:${cfg.textColor};--m-top:${m.top}mm;--m-right:${m.right}mm;--m-bottom:${m.bottom}mm;--m-left:${m.left}mm;`
    };
  }
  function docTitle(type, doc, ctx) {
    const key = doc.language === "bn" ? ctx.prefs?.bnTitles?.[type] || type : type;
    return (DICT[key] || DICT[type])[doc.language] || DICT[type].en;
  }
  function ownText(v, lang) {
    if (!v) return "";
    if (typeof v === "string") return v.trim();
    return String(v[lang === "bn" ? "bn" : "en"] || "").trim();
  }
  function initials(name) {
    return esc(String(name || "").split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "\u2022");
  }
  function contactBits(profile, cfg) {
    const c = cfg.contact || {};
    return [c.phone && profile.phone, c.email && profile.email, c.whatsapp && profile.whatsapp && profile.whatsapp !== profile.phone && `WhatsApp ${profile.whatsapp}`, c.website && profile.website].filter(Boolean);
  }
  function makeHeader({ doc, ctx, title, number, statusTag }) {
    const { profile, template: cfg } = ctx;
    const o = fmtOpts(doc, ctx);
    const logo = cfg.showLogo ? profile.logo ? `<img class="doc-logo" src="${esc(profile.logo)}" alt="">` : `<div class="doc-logo-mark">${initials(profile.brandName || profile.fullName)}</div>` : "";
    const bits = contactBits(profile, cfg);
    const address = cfg.contact?.address && profile.address ? `<div class="doc-brand-contact wrap">${esc(profile.address)}</div>` : "";
    const brand = `<div class="doc-brand">${logo}<div>
      <div class="doc-brand-name">${esc(profile.brandName || profile.fullName)}</div>
      ${profile.title && cfg.showTagline !== false ? `<div class="doc-brand-title">${esc(profile.title)}</div>` : ""}
      ${bits.length ? `<div class="doc-brand-contact">${bits.map(esc).join(" &nbsp;\xB7&nbsp; ")}</div>` : ""}
      ${address}
    </div></div>`;
    const titleBlock = `<div class="doc-title-block">
      <div class="doc-title">${esc(title)}</div>
      <div class="doc-number">${esc(digits(number || "", o))}</div>
      ${statusTag ? `<div class="doc-status-tag">${esc(statusTag)}</div>` : ""}
    </div>`;
    const layout = cfg.headerLayout || "classic";
    return (first) => first ? `<div class="doc-header ${layout}">${brand}${titleBlock}</div>` : `<div class="doc-header-cont"><span><strong>${esc(profile.brandName || profile.fullName)}</strong> \xB7 ${esc(title)}</span><span><strong>${esc(digits(number || "", o))}</strong> \xB7 ${esc(t("continued", doc.language))}</span></div>`;
  }
  function makeFooter({ doc, ctx }) {
    const { profile, template: cfg } = ctx;
    const o = fmtOpts(doc, ctx);
    const left = cfg.footerLayout === "contact" ? esc([profile.brandName || profile.fullName, ...contactBits(profile, cfg)].join("  \xB7  ")) : cfg.footerLayout === "simple" ? esc(ownText(cfg.footerText, doc.language) || t("thankYou", doc.language)) : "";
    return (n, total) => {
      const pg = total ? `${t("page", doc.language)} ${digits(n, o)} ${t("of", doc.language)} ${digits(total, o)}` : "";
      return cfg.footerLayout === "minimal" ? `<div class="doc-footer minimal"><span class="pg">${esc(pg)}</span></div>` : `<div class="doc-footer"><span class="wrap">${left}</span><span class="pg">${esc(pg)}</span></div>`;
    };
  }
  function partiesBlock({ doc, ctx, partyLabel, meta }) {
    const c = ctx.client || doc.client || {};
    const showContact = ctx.template.sections?.clientContact !== false;
    const lines = [
      c.contactPerson && (c.designation ? `${c.contactPerson}, ${c.designation}` : c.contactPerson),
      showContact && c.address,
      showContact && [c.phone, c.email].filter(Boolean).join("  \xB7  ")
    ].filter(Boolean);
    return `<div class="doc-parties">
    <div><div class="doc-label">${esc(partyLabel)}</div>
      <div class="doc-client-name wrap">${esc(c.name || "\u2014")}</div>
      ${lines.length ? `<div class="doc-client-lines wrap">${lines.map(esc).join("\n")}</div>` : ""}</div>
    <div><table class="doc-meta"><tbody>${meta.filter(([, v]) => v).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div>
  </div>`;
  }
  function money(v, doc, ctx) {
    return formatMoney(v, fmtOpts(doc, ctx));
  }
  function date(v, doc, ctx) {
    return formatDate(v, fmtOpts(doc, ctx));
  }
  function totalsBlock(rows, doc, ctx) {
    return `<div class="doc-totals-wrap"><table class="doc-totals"><tbody>${rows.filter(Boolean).map(([label, v, cls]) => `<tr class="${cls || ""}"><td>${esc(label)}</td><td class="num">${esc(typeof v === "number" ? money(v, doc, ctx) : v)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  var PAY_FIELDS = {
    bank: ["accountHolder", "bankName", "branch", "accountNumber", "accountType", "routingNumber"],
    bkash: ["accountHolder", "mobileNumber", "accountType"],
    nagad: ["accountHolder", "mobileNumber", "accountType"],
    rocket: ["accountHolder", "mobileNumber", "accountType"],
    custom: ["accountHolder", "accountNumber"]
  };
  function paymentMethodsBlock(methods, doc) {
    if (!methods || !methods.length) return "";
    const lang = doc.language;
    const cards = methods.map((m) => {
      const rows = PAY_FIELDS[m.type].map((f) => {
        const v = f === "accountType" && m.type !== "bank" ? m.walletType : m[f];
        return v ? `<div class="doc-pay-row"><span>${esc(t(f, lang))}</span><span class="wrap">${esc(v)}</span></div>` : "";
      }).join("");
      const name = m.type === "custom" && m.methodName ? m.methodName : m.label;
      return `<div class="doc-pay"><div class="doc-pay-name">${esc(name)}</div>${rows}${m.instructions ? `<div class="doc-pay-note">${esc(m.instructions)}</div>` : ""}</div>`;
    }).join("");
    return `<div class="doc-section"><div class="doc-section-title">${esc(t("paymentInstructions", lang))}</div><div class="doc-pay-grid">${cards}</div></div>`;
  }
  function signatureBlock(doc, ctx) {
    const { profile, template: cfg } = ctx;
    if (!cfg.showSignature || cfg.sections?.signature === false) return "";
    return `<div class="doc-sign"><div class="doc-sign-box">
    <div class="doc-sign-img">${profile.signature ? `<img src="${esc(profile.signature)}" alt="">` : ""}</div>
    <div class="doc-sign-line">${esc(profile.signatureName || profile.fullName || "")}</div>
    <div class="doc-sign-cap">${esc(ownText(cfg.signatureCaption, doc.language) || t("authorizedSignature", doc.language))}</div>
  </div></div>`;
  }

  // js/templates/quotation-template.js
  var STATUS_TAG = { draft: "draft", rejected: "rejected", expired: "expired" };
  function itemsTable(doc, ctx, { contLabel } = {}) {
    const lang = doc.language;
    const o = fmtOpts(doc, ctx);
    const items = (doc.items || []).filter((i) => i.name || i.description || i.unitPrice);
    const hasDisc = items.some((i) => i.discount && Number(i.discount.value) > 0);
    const cols = ctx.template.columns || {};
    const showSl = cols.sl !== false, showUnit = cols.unit !== false;
    const head = `<tr>
    ${showSl ? `<th class="c-sl">${esc(t("sl", lang))}</th>` : ""}
    <th>${esc(t("service", lang))} / ${esc(t("description", lang))}</th>
    <th class="c-qty">${esc(t("quantity", lang))}</th>
    ${showUnit ? `<th class="c-unit">${esc(t("unit", lang))}</th>` : ""}
    <th class="c-price">${esc(t("unitPrice", lang))}</th>
    ${hasDisc ? `<th class="c-disc">${esc(t("discount", lang))}</th>` : ""}
    <th class="c-total">${esc(t("lineTotal", lang))}</th></tr>`;
    const rows = items.map((it, i) => {
      const lt = lineTotals(it);
      const disc = it.discount && Number(it.discount.value) > 0 ? it.discount.type === "percent" ? `${digits(it.discount.value, o)}%` : money(lt.discount, doc, ctx) : "";
      return `<tr>
      ${showSl ? `<td class="c-sl">${esc(digits(i + 1, o))}</td>` : ""}
      <td><div class="doc-item-name">${esc(it.name || "\u2014")}</div>${it.description ? `<div class="doc-item-desc">${esc(it.description)}</div>` : ""}</td>
      <td class="c-qty num">${esc(formatNumber(it.quantity, o))}</td>
      ${showUnit ? `<td class="c-unit wrap">${esc(unitLabel(it.unit, lang))}</td>` : ""}
      <td class="c-price num">${esc(money(it.unitPrice, doc, ctx))}</td>
      ${hasDisc ? `<td class="c-disc num">${esc(disc)}</td>` : ""}
      <td class="c-total num">${esc(money(lt.total, doc, ctx))}</td></tr>`;
    });
    return {
      kind: "table",
      tableClass: `doc-table style-${ctx.template.tableStyle || "lined"}`,
      head,
      rows,
      contLabel: contLabel || `${t("continued", lang)} \u2192`
    };
  }
  function totalsRows(doc, ctx, totals) {
    const lang = doc.language;
    const o = fmtOpts(doc, ctx);
    const d = doc.discount;
    const discLabel = d && d.type === "percent" && Number(d.value) > 0 ? `${t("discount", lang)} (${digits(d.value, o)}%)` : t("discount", lang);
    return [
      [t("subtotal", lang), totals.subtotal, ""],
      totals.lineDiscounts ? [`${t("discount", lang)} (${lang === "bn" ? "\u0986\u0987\u099F\u09C7\u09AE" : "items"})`, -totals.lineDiscounts, "muted"] : null,
      totals.docDiscount ? [discLabel, -totals.docDiscount, "muted"] : null,
      totals.taxRate ? [`${doc.tax.label || t("tax", lang)} (${digits(totals.taxRate, o)}%)`, totals.tax, ""] : null
    ];
  }
  function buildQuotation(doc, ctx) {
    const lang = doc.language;
    const cfg = ctx.template;
    const sec = cfg.sections || {};
    const totals = documentTotals(doc);
    const title = docTitle("quotation", doc, ctx);
    const statusTag = STATUS_TAG[doc.status] ? t(STATUS_TAG[doc.status], lang) : "";
    const blocks = [];
    blocks.push({
      kind: "html",
      html: partiesBlock({
        doc,
        ctx,
        partyLabel: t("preparedFor", lang),
        meta: [
          [t("quotationNo", lang), digits(doc.number || "\u2014", fmtOpts(doc, ctx))],
          [t("issueDate", lang), date(doc.issueDate, doc, ctx)],
          [t("validUntil", lang), date(doc.validUntil, doc, ctx)]
        ]
      })
    });
    if (doc.projectTitle) {
      blocks.push({ kind: "html", html: `<div class="doc-project"><div class="doc-label">${esc(t("project", lang))}</div><div class="doc-project-title wrap">${esc(doc.projectTitle)}</div></div>` });
    }
    const textSection = (key, text, enabled) => {
      if (enabled === false) return;
      const paragraphs = toParagraphs(text);
      if (paragraphs.length) blocks.push({ kind: "text", title: t(key, lang), paragraphs, contWord: t("continued", lang) });
    };
    const p = doc.project || {};
    textSection("projectOverview", p.overview, sec.projectOverview);
    textSection("projectScope", p.scope, sec.projectScope);
    textSection("deliverables", p.deliverables, sec.deliverables);
    blocks.push(itemsTable(doc, ctx));
    blocks.push({
      kind: "html",
      html: totalsBlock([...totalsRows(doc, ctx, totals), [t("grandTotal", lang), totals.total, "grand"]], doc, ctx)
    });
    textSection("timeline", p.timeline, sec.timeline);
    textSection("milestones", p.milestones, sec.milestones);
    const tm = doc.terms || {};
    textSection("paymentTerms", tm.paymentTerms, sec.paymentTerms);
    textSection("advancePayment", tm.advancePayment, sec.paymentTerms);
    textSection("deliveryTimeline", tm.deliveryTimeline, sec.timeline);
    textSection("revisionPolicy", tm.revisionPolicy, sec.revisionPolicy);
    textSection("terms", tm.terms, sec.terms);
    textSection("notes", tm.notes, sec.notes);
    if (sec.paymentInstructions !== false) {
      const pm = paymentMethodsBlock(ctx.paymentMethods, doc);
      if (pm) blocks.push({ kind: "html", html: pm });
    }
    const sig = signatureBlock(doc, ctx);
    if (sig) blocks.push({ kind: "html", html: sig, keepWithPrev: true });
    return {
      ...pageSetup(doc, ctx),
      header: makeHeader({ doc, ctx, title, number: doc.number || (lang === "bn" ? "\u0996\u09B8\u09A1\u09BC\u09BE" : "DRAFT"), statusTag }),
      footer: makeFooter({ doc, ctx }),
      blocks
    };
  }

  // js/templates/invoice-template.js
  var TAGGED = ["draft", "paid", "partiallyPaid", "overdue", "cancelled"];
  function buildInvoice(doc, ctx) {
    const lang = doc.language;
    const o = fmtOpts(doc, ctx);
    const cfg = ctx.template;
    const sec = cfg.sections || {};
    const totals = documentTotals(doc);
    const payments = (ctx.payments || []).filter((p) => !p.reversed).sort((a, b) => (a.date || "").localeCompare(b.date || ""));
    const paid = paidAmount(payments);
    const st = invoiceStatus(doc, payments);
    const title = docTitle("invoice", doc, ctx);
    const statusTag = TAGGED.includes(st) ? t(st, lang) : "";
    const blocks = [];
    blocks.push({
      kind: "html",
      html: partiesBlock({
        doc,
        ctx,
        partyLabel: t("billedTo", lang),
        meta: [
          [t("invoiceNo", lang), digits(doc.number || "\u2014", o)],
          [t("issueDate", lang), date(doc.issueDate, doc, ctx)],
          [t("dueDate", lang), date(doc.dueDate, doc, ctx)],
          [t("relatedQuotation", lang), doc.quotationNumber ? digits(doc.quotationNumber, o) : ""]
        ]
      })
    });
    if (doc.projectTitle) {
      blocks.push({ kind: "html", html: `<div class="doc-project"><div class="doc-label">${esc(t("project", lang))}</div><div class="doc-project-title wrap">${esc(doc.projectTitle)}</div></div>` });
    }
    const textSection = (key, text, enabled) => {
      if (enabled === false) return;
      const paragraphs = toParagraphs(text);
      if (paragraphs.length) blocks.push({ kind: "text", title: t(key, lang), paragraphs, contWord: t("continued", lang) });
    };
    textSection("projectOverview", doc.project?.overview, true);
    blocks.push(itemsTable(doc, ctx));
    const rows = [...totalsRows(doc, ctx, totals), [t("grandTotal", lang), totals.total, "grand"]];
    if (doc.status !== "draft" && doc.status !== "cancelled" && paid > 0) {
      rows.push([t("amountPaid", lang), -paid, "muted sep"]);
      rows.push([t("balanceDue", lang), totals.total - paid, "due"]);
    }
    blocks.push({ kind: "html", html: totalsBlock(rows, doc, ctx) });
    if (sec.paymentHistory !== false && payments.length) {
      blocks.push({
        kind: "table",
        title: t("paymentHistory", lang),
        tableClass: `doc-table doc-pay-history style-${cfg.tableStyle || "lined"}`,
        head: `<tr><th>${esc(t("date", lang))}</th><th>${esc(t("paymentMethod", lang))}</th><th>${esc(t("transactionId", lang))}</th><th class="c-total">${esc(t("amount", lang))}</th></tr>`,
        rows: payments.map((p) => `<tr><td class="nowrap">${esc(date(p.date, doc, ctx))}</td><td>${esc(p.methodLabel || "")}</td><td class="wrap">${esc(p.transactionId || "\u2014")}</td><td class="c-total num">${esc(money(p.amount, doc, ctx))}</td></tr>`),
        contLabel: `${t("continued", lang)} \u2192`,
        contWord: t("continued", lang)
      });
    }
    const tm = doc.terms || {};
    textSection("paymentTerms", tm.paymentTerms, sec.paymentTerms);
    textSection("terms", tm.terms, sec.terms);
    textSection("notes", tm.notes, sec.notes);
    if (doc.status === "cancelled" && doc.cancelReason) textSection("cancelled", doc.cancelReason, true);
    if (sec.paymentInstructions !== false && st !== "paid" && st !== "cancelled") {
      const pm = paymentMethodsBlock(ctx.paymentMethods, doc);
      if (pm) blocks.push({ kind: "html", html: pm });
    }
    const sig = signatureBlock(doc, ctx);
    if (sig) blocks.push({ kind: "html", html: sig, keepWithPrev: true });
    return {
      ...pageSetup(doc, ctx),
      header: makeHeader({ doc, ctx, title, number: doc.number || (lang === "bn" ? "\u0996\u09B8\u09A1\u09BC\u09BE" : "DRAFT"), statusTag }),
      footer: makeFooter({ doc, ctx }),
      blocks
    };
  }

  // js/templates/receipt-template.js
  function buildReceipt(doc, ctx) {
    const lang = doc.language;
    const o = fmtOpts(doc, ctx);
    const sec = ctx.template.sections || {};
    const f = doc.figures || ctx.figures || {};
    const isVoid = doc.status === "void";
    const full = f.remaining <= 0;
    const title = docTitle("receipt", doc, ctx);
    const p = doc.payment || {};
    const blocks = [];
    blocks.push({
      kind: "html",
      html: partiesBlock({
        doc,
        ctx,
        partyLabel: t("receivedFrom", lang),
        meta: [
          [t("receiptNo", lang), digits(doc.number, o)],
          [t("receiptDate", lang), date(doc.issueDate, doc, ctx)],
          [t("relatedInvoice", lang), digits(doc.invoiceNumber || "", o)],
          [t("relatedQuotation", lang), doc.quotationNumber ? digits(doc.quotationNumber, o) : ""]
        ]
      })
    });
    blocks.push({
      kind: "html",
      html: `<div class="doc-amount-box ${isVoid ? "void" : ""}">
      <div><div class="doc-label">${esc(t("amountReceived", lang))}</div>
        <div class="doc-amount">${esc(money(doc.amount, doc, ctx))}</div></div>
      <div class="doc-amount-status">${esc(isVoid ? t("void", lang) : t(full ? "fullPaymentReceived" : "partialPaymentReceived", lang))}</div>
    </div>`
    });
    if (doc.projectTitle) {
      blocks.push({ kind: "html", html: `<div class="doc-project"><div class="doc-label">${esc(t("project", lang))}</div><div class="doc-project-title wrap">${esc(doc.projectTitle)}</div></div>` });
    }
    const detail = [
      [t("paymentDate", lang), date(p.date, doc, ctx)],
      [t("paymentMethod", lang), p.method],
      [t("transactionId", lang), p.transactionId],
      [t("reference", lang), p.reference]
    ].filter(([, v]) => v);
    const detailHtml = `<div class="doc-section"><div class="doc-section-title">${esc(t("paymentDetails", lang))}</div>
    <table class="doc-meta doc-kv"><tbody>${detail.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="wrap">${esc(v)}</td></tr>`).join("")}</tbody></table></div>`;
    const summary = sec.paymentBreakdown === false ? "" : `<div class="doc-section"><div class="doc-section-title">${esc(t("paymentSummary", lang))}</div>${totalsBlock([
      [t("invoiceTotal", lang), f.invoiceTotal, ""],
      [t("previouslyPaid", lang), f.previous, "muted"],
      [t("currentPayment", lang), f.current, ""],
      [t("cumulativePaid", lang), f.cumulative, "sep"],
      [t("remainingBalance", lang), f.remaining, "grand"]
    ], doc, ctx).replace("doc-totals-wrap", "doc-totals-wrap left")}</div>`;
    blocks.push({ kind: "html", html: `<div class="doc-receipt-grid">${detailHtml}${summary}</div>` });
    blocks.push({ kind: "html", html: `<p class="doc-confirm">${esc(isVoid ? t("voidNote", lang) : t("confirmationNote", lang))}${isVoid && doc.voidReason ? ` (${esc(doc.voidReason)})` : ""}</p>` });
    if (sec.notes !== false) {
      const paragraphs = toParagraphs(doc.notes);
      if (paragraphs.length) blocks.push({ kind: "text", title: t("notes", lang), paragraphs, contWord: t("continued", lang) });
    }
    const sig = signatureBlock(doc, ctx);
    if (sig) blocks.push({ kind: "html", html: sig, keepWithPrev: true });
    return {
      ...pageSetup(doc, ctx),
      header: makeHeader({ doc, ctx, title, number: doc.number, statusTag: isVoid ? t("void", lang) : "" }),
      footer: makeFooter({ doc, ctx }),
      blocks
    };
  }

  // js/templates/index.js
  var BUILDERS = { quotation: buildQuotation, invoice: buildInvoice, receipt: buildReceipt };
  function buildTemplate(doc, ctx) {
    const b = BUILDERS[doc.type];
    if (!b) throw new Error(`No template for ${doc.type} yet.`);
    return b(doc, ctx);
  }
  async function renderPages(doc, ctx, host) {
    return paginate(buildTemplate(doc, ctx), host);
  }

  // js/templates/design-samples.js
  var TXT = {
    en: {
      client: { name: "Bright Leaf Agency", contactPerson: "Farhana Rahman", designation: "Marketing Lead", address: "House 12, Road 5, Dhanmondi, Dhaka 1205", phone: "+880 1711-000000", email: "hello@brightleaf.example" },
      project: "Product launch video campaign",
      overview: "A short launch campaign for the new skincare line: one hero video and supporting social cuts.",
      items: [
        ["Talking Head Video Editing", "Cutting, colour correction, captions and sound clean-up.", 4, "Video", 3e5],
        ["Motion Graphics", "Animated titles and product call-outs.", 2, "Video", 5e5],
        ["Content Strategy", "Posting plan and hooks for four weeks.", 1, "Month", 8e5]
      ],
      paymentTerms: "50% advance before work starts; the rest on final delivery.",
      terms: "Two rounds of revisions are included.\nRaw footage is supplied by the client.",
      notes: "",
      method: "bKash",
      txn: "BK7X29QD41"
    },
    bn: {
      client: { name: "\u09AC\u09CD\u09B0\u09BE\u0987\u099F \u09B2\u09BF\u09AB \u098F\u099C\u09C7\u09A8\u09CD\u09B8\u09BF", contactPerson: "\u09AB\u09BE\u09B0\u09B9\u09BE\u09A8\u09BE \u09B0\u09B9\u09AE\u09BE\u09A8", designation: "\u09AE\u09BE\u09B0\u09CD\u0995\u09C7\u099F\u09BF\u0982 \u09B2\u09BF\u09A1", address: "\u09AC\u09BE\u09A1\u09BC\u09BF \u09E7\u09E8, \u09B0\u09CB\u09A1 \u09EB, \u09A7\u09BE\u09A8\u09AE\u09A8\u09CD\u09A1\u09BF, \u09A2\u09BE\u0995\u09BE \u09E7\u09E8\u09E6\u09EB", phone: "+880 1711-000000", email: "hello@brightleaf.example" },
      project: "\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B2\u099E\u09CD\u099A \u09AD\u09BF\u09A1\u09BF\u0993 \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8",
      overview: "\u09A8\u09A4\u09C1\u09A8 \u09B8\u09CD\u0995\u09BF\u09A8\u0995\u09C7\u09AF\u09BC\u09BE\u09B0 \u09B2\u09BE\u0987\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u098F\u0995\u099F\u09BF \u09B2\u099E\u09CD\u099A \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8: \u098F\u0995\u099F\u09BF \u09AE\u09C2\u09B2 \u09AD\u09BF\u09A1\u09BF\u0993 \u0993 \u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u09AE\u09BF\u09A1\u09BF\u09AF\u09BC\u09BE\u09B0 \u099B\u09CB\u099F \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8\u0964",
      items: [
        ["\u099F\u0995\u09BF\u0982 \u09B9\u09C7\u09A1 \u09AD\u09BF\u09A1\u09BF\u0993 \u098F\u09A1\u09BF\u099F\u09BF\u0982", "\u0995\u09BE\u099F\u09BF\u0982, \u0995\u09BE\u09B2\u09BE\u09B0 \u0995\u09BE\u09B0\u09C7\u0995\u09B6\u09A8, \u0995\u09CD\u09AF\u09BE\u09AA\u09B6\u09A8 \u0993 \u09B8\u09BE\u0989\u09A8\u09CD\u09A1 \u0995\u09CD\u09B2\u09BF\u09A8-\u0986\u09AA\u0964", 4, "Video", 3e5],
        ["\u09AE\u09CB\u09B6\u09A8 \u0997\u09CD\u09B0\u09BE\u09AB\u09BF\u0995\u09CD\u09B8", "\u0985\u09CD\u09AF\u09BE\u09A8\u09BF\u09AE\u09C7\u099F\u09C7\u09A1 \u099F\u09BE\u0987\u099F\u09C7\u09B2 \u0993 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u0995\u09B2-\u0986\u0989\u099F\u0964", 2, "Video", 5e5],
        ["\u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09B8\u09CD\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u099F\u09C7\u099C\u09BF", "\u099A\u09BE\u09B0 \u09B8\u09AA\u09CD\u09A4\u09BE\u09B9\u09C7\u09B0 \u09AA\u09CB\u09B8\u09CD\u099F\u09BF\u0982 \u09AA\u09CD\u09B2\u09CD\u09AF\u09BE\u09A8 \u0993 \u09B9\u09C1\u0995\u0964", 1, "Month", 8e5]
      ],
      paymentTerms: "\u0995\u09BE\u099C \u09B6\u09C1\u09B0\u09C1\u09B0 \u0986\u0997\u09C7 \u09EB\u09E6% \u0985\u0997\u09CD\u09B0\u09BF\u09AE; \u09AC\u09BE\u0995\u09BF \u0985\u0982\u09B6 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF\u09B0 \u09B8\u09AE\u09AF\u09BC\u0964",
      terms: "\u09A6\u09C1\u0987 \u09A6\u09AB\u09BE \u09B0\u09BF\u09AD\u09BF\u09B6\u09A8 \u0985\u09A8\u09CD\u09A4\u09B0\u09CD\u09AD\u09C1\u0995\u09CD\u09A4\u0964\n\u0995\u09BE\u0981\u099A\u09BE \u09AB\u09C1\u099F\u09C7\u099C \u0995\u09CD\u09B2\u09BE\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09B8\u09B0\u09AC\u09B0\u09BE\u09B9 \u0995\u09B0\u09AC\u09C7\u09A8\u0964",
      notes: "",
      method: "\u09AC\u09BF\u0995\u09BE\u09B6",
      txn: "BK7X29QD41"
    }
  };
  var ISSUE = "2026-12-09";
  function designSample(type, lang = "en") {
    const s = TXT[lang === "bn" ? "bn" : "en"];
    const base = {
      id: "design-sample",
      language: lang,
      bnNumerals: "bn",
      currency: "BDT",
      issueDate: ISSUE,
      client: s.client,
      projectTitle: s.project
    };
    const items = s.items.map(([name, description, quantity, unit, unitPrice], i) => ({ id: "i" + i, name, description, quantity, unit, unitPrice, discount: null }));
    const common = {
      ...base,
      items,
      discount: { type: "percent", value: 0 },
      tax: { enabled: false, rate: 0, label: "" },
      project: { overview: s.overview, scope: "", deliverables: "", timeline: "", milestones: "" },
      terms: { paymentTerms: s.paymentTerms, advancePayment: "", deliveryTimeline: "", revisionPolicy: "", terms: s.terms, notes: s.notes }
    };
    const payment = { id: "PAY-S1", date: "2026-12-05", amount: 15e5, methodLabel: s.method, transactionId: s.txn, reversed: false };
    if (type === "quotation") {
      return { doc: { ...common, type, number: "QT-2026-001", status: "sent", validUntil: "2026-12-24" }, extra: {} };
    }
    if (type === "invoice") {
      return {
        doc: { ...common, type, number: "INV-2026-001", status: "unpaid", dueDate: "2026-12-16", quotationNumber: "QT-2026-001" },
        extra: { payments: [payment] }
      };
    }
    return {
      doc: {
        ...base,
        type: "receipt",
        number: "RC-2026-001",
        status: "issued",
        invoiceNumber: "INV-2026-001",
        quotationNumber: "QT-2026-001",
        amount: payment.amount,
        notes: "",
        payment: { date: payment.date, method: s.method, transactionId: s.txn, reference: "" },
        figures: { invoiceTotal: 3e6, previous: 0, current: 15e5, cumulative: 15e5, remaining: 15e5, earlierCount: 0 }
      },
      extra: {}
    };
  }

  // js/modules/settings/design.js
  var FONTS = { inter: "Inter + Noto Sans Bengali", noto: "Noto Sans Bengali (all text)", system: "System sans-serif" };
  var currentType = "quotation";
  var previewLang = "en";
  function readConfig(form, base) {
    const d = formData(form);
    return {
      ...base,
      version: TEMPLATE_VERSION,
      primaryColor: d.primaryColor.toUpperCase(),
      accentColor: d.accentColor.toUpperCase(),
      textColor: d.textColor.toUpperCase(),
      font: d.font,
      bodySize: d.bodySize,
      headerLayout: d.headerLayout,
      logoSize: d.logoSize,
      footerLayout: d.footerLayout,
      footerText: { en: String(d.footerTextEn || "").trim(), bn: String(d.footerTextBn || "").trim() },
      tableStyle: d.tableStyle,
      tableHead: d.tableHead,
      columns: { sl: !!d.col_sl, unit: !!d.col_unit },
      pageSize: d.pageSize,
      margins: { top: +d.mTop, right: +d.mRight, bottom: +d.mBottom, left: +d.mLeft },
      showLogo: !!d.showLogo,
      showTagline: !!d.showTagline,
      showSignature: !!d.showSignature,
      signatureCaption: { en: String(d.sigEn || "").trim(), bn: String(d.sigBn || "").trim() },
      contact: Object.fromEntries(Object.keys(base.contact).map((k) => [k, !!d["contact_" + k]])),
      sections: Object.fromEntries(Object.keys(base.sections).map((k) => [k, !!d["section_" + k]]))
    };
  }
  function measureHost() {
    let h = document.getElementById("design-measure");
    if (!h) {
      h = document.createElement("div");
      h.id = "design-measure";
      h.className = "doc-measure";
      document.body.appendChild(h);
    }
    return h;
  }
  async function render5(el2, ctx) {
    const [templates, profile, prefs, methods] = await Promise.all([getTemplates(), getProfile(), getPreferences(), getPaymentMethods()]);
    let cfg = templates[currentType];
    const isTable = currentType !== "receipt";
    mount(el2, html`
    <div class="row" style="margin-bottom:16px;justify-content:space-between">
      ${segmented({ name: "docType", value: currentType, options: DOC_TYPE_LABELS })}
      <span class="muted small">Each document type has its own design. Sent and issued documents keep the design they were sent with.</span>
    </div>
    <div class="design-layout">
      <form class="card" id="design-form" novalidate>
        <div class="card-body">
          <div class="form-section">
            <h3>Colours and font</h3>
            <div class="form-grid form-grid-3">
              ${colorField({ name: "primaryColor", label: "Primary colour", value: cfg.primaryColor })}
              ${colorField({ name: "accentColor", label: "Accent colour", value: cfg.accentColor, hint: "Used for table headings and highlight boxes." })}
              ${colorField({ name: "textColor", label: "Text colour", value: cfg.textColor })}
            </div>
            <div class="form-grid" style="margin-top:16px">
              ${selectField({ name: "font", label: "Document font", value: cfg.font, options: FONTS, hint: "Bangla text always uses Noto Sans Bengali for correct conjuncts." })}
              ${segmented({ name: "bodySize", label: "Body text size", value: cfg.bodySize, options: { small: "Small", normal: "Normal", large: "Large" } })}
            </div>
          </div>
          <div class="form-section">
            <h3>Header and logo</h3>
            <p class="section-desc">The logo, signature image and contact details come from the <a href="#/settings/profile">Business profile</a>.</p>
            <div class="stack" style="gap:16px">
              ${segmented({ name: "headerLayout", label: "Header layout", value: cfg.headerLayout, options: { classic: "Classic", centered: "Centered", band: "Colour band" } })}
              ${segmented({ name: "logoSize", label: "Logo size", value: cfg.logoSize, options: { small: "Small", medium: "Medium", large: "Large" } })}
              <div class="row" style="gap:24px">
                ${checkField({ name: "showLogo", label: "Show logo", checked: cfg.showLogo })}
                ${checkField({ name: "showTagline", label: "Show professional title", checked: cfg.showTagline })}
              </div>
              <div><span class="field-label">Contact details in the header</span>
                <div class="row" style="gap:24px">
                  ${Object.keys(cfg.contact).map((k) => checkField({ name: "contact_" + k, label: { email: "Email", phone: "Phone", whatsapp: "WhatsApp", website: "Website", address: "Address" }[k], checked: cfg.contact[k] }))}
                </div></div>
            </div>
          </div>
          <div class="form-section">
            <h3>Table layout</h3>
            <div class="stack" style="gap:16px">
              ${segmented({ name: "tableStyle", label: "Table style", value: cfg.tableStyle, options: { lined: "Lined", striped: "Striped", bordered: "Bordered", minimal: "Minimal" } })}
              ${segmented({ name: "tableHead", label: "Heading row", value: cfg.tableHead, options: { accent: "Light (accent colour)", primary: "Solid (primary colour)" } })}
              ${isTable ? html`<div class="row" style="gap:24px">
                ${checkField({ name: "col_sl", label: "Serial number column", checked: cfg.columns.sl })}
                ${checkField({ name: "col_unit", label: "Unit column", checked: cfg.columns.unit })}
              </div>` : html`<input type="hidden" name="col_sl" value="${cfg.columns.sl ? "on" : ""}"><input type="hidden" name="col_unit" value="${cfg.columns.unit ? "on" : ""}">`}
            </div>
          </div>
          <div class="form-section">
            <h3>Footer</h3>
            <div class="stack" style="gap:16px">
              ${segmented({ name: "footerLayout", label: "Footer layout", value: cfg.footerLayout, options: { contact: "Contact details", simple: "Own line", minimal: "Page number only" } })}
              <div class="form-grid" data-footer-text>
                ${textField({ name: "footerTextEn", label: "Footer line (English)", value: cfg.footerText.en, placeholder: "Thank you for your business." })}
                ${textField({ name: "footerTextBn", label: "Footer line (Bangla)", value: cfg.footerText.bn, placeholder: "\u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u099C \u0995\u09B0\u09A4\u09C7 \u09AA\u09C7\u09B0\u09C7 \u0986\u09AE\u09B0\u09BE \u0986\u09A8\u09A8\u09CD\u09A6\u09BF\u09A4\u0964", lang: "bn" })}
              </div>
            </div>
          </div>
          <div class="form-section">
            <h3>Signature</h3>
            <div class="stack" style="gap:16px">
              ${checkField({ name: "showSignature", label: "Show signature block", checked: cfg.showSignature })}
              <div class="form-grid">
                ${textField({ name: "sigEn", label: "Caption (English)", value: cfg.signatureCaption.en, placeholder: "Authorized Signature" })}
                ${textField({ name: "sigBn", label: "Caption (Bangla)", value: cfg.signatureCaption.bn, placeholder: "\u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09BF\u09A4 \u09B8\u09CD\u09AC\u09BE\u0995\u09CD\u09B7\u09B0", lang: "bn" })}
              </div>
            </div>
          </div>
          <div class="form-section">
            <h3>Page</h3>
            <div class="stack" style="gap:16px">
              ${segmented({ name: "pageSize", label: "Page size", value: cfg.pageSize, options: { A4: "A4 (210 \xD7 297 mm)", Letter: "Letter" } })}
              <div><span class="field-label">Margins in millimetres, between 8 and 30</span>
              <div class="form-grid form-grid-4">
                ${numberField({ name: "mTop", label: "Top", value: cfg.margins.top, min: 8, max: 30, suffix: "mm" })}
                ${numberField({ name: "mRight", label: "Right", value: cfg.margins.right, min: 8, max: 30, suffix: "mm" })}
                ${numberField({ name: "mBottom", label: "Bottom", value: cfg.margins.bottom, min: 8, max: 30, suffix: "mm" })}
                ${numberField({ name: "mLeft", label: "Left", value: cfg.margins.left, min: 8, max: 30, suffix: "mm" })}
              </div></div>
            </div>
          </div>
          <div class="form-section">
            <h3>Optional sections</h3>
            <p class="section-desc">Hidden sections are left out of this document type even when they have content.</p>
            <div class="form-grid">
              ${Object.keys(cfg.sections).map((k) => checkField({ name: "section_" + k, label: SECTION_LABELS[k], checked: cfg.sections[k] }))}
            </div>
          </div>
        </div>
        <div class="card-foot" style="justify-content:space-between">
          <div class="row">
            <button type="button" class="btn" data-act="reset">${icon("refresh")} Reset to default</button>
            <button type="button" class="btn btn-ghost" data-act="copy">Apply to all types</button>
          </div>
          <button type="submit" class="btn btn-primary">Save ${DOC_TYPE_LABELS[currentType].toLowerCase()} design</button>
        </div>
      </form>
      <aside class="sample-wrap">
        <div class="row" style="justify-content:space-between;margin-bottom:8px">
          <span class="small muted">Live preview, sample content</span>
          ${segmented({ name: "previewLang", value: previewLang, options: { en: "English", bn: "\u09AC\u09BE\u0982\u09B2\u09BE" } })}
        </div>
        <div class="doc-preview design-preview" id="design-sample" aria-live="polite"></div>
        <div class="small muted" id="design-pages" style="margin-top:6px"></div>
      </aside>
    </div>`);
    const form = el2.querySelector("#design-form");
    const sampleEl = el2.querySelector("#design-sample");
    const pagesNote = el2.querySelector("#design-pages");
    bindColorFields(form);
    let drawId = 0;
    const draw = async () => {
      const id = ++drawId;
      const { doc, extra } = designSample(currentType, previewLang);
      const rctx = {
        profile,
        template: cfg,
        prefs: { dateFormat: prefs.dateFormat, bnTitles: prefs.bnTitles },
        paymentMethods: methods.filter((m) => m.enabled).slice(0, 2),
        client: doc.client,
        ...extra
      };
      try {
        const pages = await renderPages(doc, rctx, measureHost());
        if (id !== drawId || !sampleEl.isConnected) return;
        const width = Math.max(220, Math.min(sampleEl.clientWidth - 32, 420));
        showScaled(sampleEl, pages, width);
        pagesNote.textContent = `${pages.length} page${pages.length > 1 ? "s" : ""} \xB7 ${cfg.pageSize === "Letter" ? "Letter" : "A4"}`;
      } catch (e) {
        console.error(e);
        pagesNote.textContent = `Preview failed: ${e.message}`;
      }
    };
    const footerFields = el2.querySelector("[data-footer-text]");
    const syncFooter = () => {
      footerFields.hidden = formData(form).footerLayout !== "simple";
    };
    syncFooter();
    let timer = null;
    const refresh = () => {
      syncFooter();
      const ok = ["primaryColor", "accentColor", "textColor"].every((n) => /^#[0-9a-f]{6}$/i.test(form.elements[n].value));
      const m = ["mTop", "mRight", "mBottom", "mLeft"].every((n) => {
        const v = +form.elements[n].value;
        return v >= 8 && v <= 30;
      });
      if (!ok || !m) return;
      cfg = readConfig(form, cfg);
      clearTimeout(timer);
      timer = setTimeout(draw, 150);
    };
    draw();
    el2.querySelectorAll("input[name=previewLang]").forEach((r) => r.addEventListener("change", () => {
      previewLang = r.value;
      draw();
    }));
    form.addEventListener("input", () => {
      ctx.markDirty();
      refresh();
    });
    form.addEventListener("change", refresh);
    el2.querySelectorAll("input[name=docType]").forEach((r) => r.addEventListener("change", async () => {
      if (ctx.dirty) {
        const ok = await confirmDialog({ title: "Discard unsaved design changes?", message: `Your changes to the ${DOC_TYPE_LABELS[currentType].toLowerCase()} design are not saved yet.`, confirmLabel: "Discard", danger: true, cancelLabel: "Keep editing" });
        if (!ok) {
          el2.querySelector(`input[name=docType][value=${currentType}]`).checked = true;
          return;
        }
      }
      currentType = r.value;
      ctx.markClean();
      render5(el2, ctx);
    }));
    const schema = {
      primaryColor: [rules.hexColor()],
      accentColor: [rules.hexColor()],
      textColor: [rules.hexColor()],
      mTop: [rules.range(8, 30, "Top margin")],
      mRight: [rules.range(8, 30, "Right margin")],
      mBottom: [rules.range(8, 30, "Bottom margin")],
      mLeft: [rules.range(8, 30, "Left margin")]
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!validateForm(form, schema)) {
        toast("Please fix the highlighted fields.", "warning");
        return;
      }
      cfg = readConfig(form, cfg);
      await saveTemplate(currentType, cfg);
      ctx.markClean();
      toast(`${DOC_TYPE_LABELS[currentType]} design saved.`);
    });
    form.querySelector("[data-act=reset]").addEventListener("click", async () => {
      const ok = await confirmDialog({ title: "Reset to the default design?", message: `The ${DOC_TYPE_LABELS[currentType].toLowerCase()} design returns to the original Business Document Studio template. Issued documents are not affected.`, confirmLabel: "Reset" });
      if (!ok) return;
      await saveTemplate(currentType, defaultTemplate(currentType));
      ctx.markClean();
      toast("Default design restored.");
      render5(el2, ctx);
    });
    form.querySelector("[data-act=copy]").addEventListener("click", async () => {
      if (!validateForm(form, schema)) return;
      const ok = await confirmDialog({ title: "Apply this design to all document types?", message: "Colours, font, text size, header, table, footer, signature, margins and page size are copied to quotations, invoices and receipts. Each type keeps its own optional-section choices.", confirmLabel: "Apply to all" });
      if (!ok) return;
      cfg = readConfig(form, cfg);
      const all = await getTemplates();
      for (const t2 of DOC_TYPES) {
        const { sections } = all[t2];
        await saveTemplate(t2, { ...cfg, sections: t2 === currentType ? cfg.sections : sections });
      }
      ctx.markClean();
      toast("Design applied to all document types.");
    });
  }

  // js/modules/settings/language.js
  var language_exports = {};
  __export(language_exports, {
    render: () => render6
  });
  function examples(prefs) {
    const today = todayISO();
    const en = { lang: "en", format: prefs.dateFormat, currency: prefs.defaultCurrency };
    const bn = { lang: "bn", bnNumerals: prefs.bnNumerals, format: prefs.dateFormat, currency: prefs.defaultCurrency };
    return html`<div class="table-wrap"><table class="table">
    <thead><tr><th></th><th>English document</th><th>বাংলা ডকুমেন্ট</th></tr></thead>
    <tbody>
      <tr><td class="muted">Title</td><td>${DICT[prefs.bnTitles.quotation].en}</td><td lang="bn">${DICT[prefs.bnTitles.quotation].bn} · ${DICT[prefs.bnTitles.invoice].bn} · ${DICT[prefs.bnTitles.receipt].bn}</td></tr>
      <tr><td class="muted">Date</td><td>${formatDate(today, en)}</td><td lang="bn">${formatDate(today, bn)}</td></tr>
      <tr><td class="muted">Amount</td><td class="num">${formatMoney(12500050, en)}</td><td class="num" lang="bn">${formatMoney(12500050, bn)}</td></tr>
      <tr><td class="muted">Label</td><td>${DICT.outstanding.en}</td><td lang="bn">${DICT.outstanding.bn}</td></tr>
    </tbody></table></div>`;
  }
  async function render6(el2, ctx) {
    const prefs = await getPreferences();
    mount(el2, html`
  <form class="card" id="lang-form" novalidate>
    <div class="card-body">
      <div class="form-section">
        <h3>Document language</h3>
        <p class="section-desc">The default for new documents. You can still choose English or বাংলা on every document.</p>
        <div class="stack" style="gap:16px">
          ${segmented({ name: "defaultLanguage", label: "Default document language", value: prefs.defaultLanguage, options: { en: "English", bn: "\u09AC\u09BE\u0982\u09B2\u09BE" } })}
          ${segmented({ name: "bnNumerals", label: "Numbers in Bangla documents", value: prefs.bnNumerals, options: { bn: "\u09AC\u09BE\u0982\u09B2\u09BE \u09B8\u0982\u0996\u09CD\u09AF\u09BE (\u09E7\u09E8\u09E9)", en: "English digits (123)" } })}
        </div>
      </div>
      <div class="form-section">
        <h3>Bangla document titles</h3>
        <p class="section-desc">Choose the wording printed at the top of Bangla documents.</p>
        <div class="form-grid form-grid-3">
          ${selectField({ name: "bnTitle_quotation", label: "Quotation", value: prefs.bnTitles.quotation, options: [{ value: "quotation", label: DICT.quotation.bn }, { value: "quotationAlt", label: DICT.quotationAlt.bn }] })}
          ${selectField({ name: "bnTitle_invoice", label: "Invoice", value: prefs.bnTitles.invoice, options: [{ value: "invoice", label: DICT.invoice.bn }, { value: "invoiceAlt", label: DICT.invoiceAlt.bn }] })}
          ${selectField({ name: "bnTitle_receipt", label: "Payment receipt", value: prefs.bnTitles.receipt, options: [{ value: "receipt", label: DICT.receipt.bn }, { value: "receiptAlt", label: DICT.receiptAlt.bn }] })}
        </div>
      </div>
      <div class="form-section">
        <h3>Currency, dates and terms</h3>
        <div class="form-grid">
          ${selectField({ name: "defaultCurrency", label: "Default currency", value: prefs.defaultCurrency, options: Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} (${c.symbol}) \u2014 ${c.name}` })) })}
          ${selectField({ name: "dateFormat", label: "Date format", value: prefs.dateFormat, options: { "DD MMM YYYY": "09 Dec 2026", "DD/MM/YYYY": "09/12/2026", "YYYY-MM-DD": "2026-12-09" } })}
          ${numberField({ name: "quotationValidityDays", label: "Quotations valid for", value: prefs.quotationValidityDays, min: 1, max: 365, suffix: "days" })}
          ${numberField({ name: "invoiceDueDays", label: "Invoices due after", value: prefs.invoiceDueDays, min: 0, max: 365, suffix: "days" })}
          ${numberField({ name: "backupReminderDays", label: "Remind me to back up after", value: prefs.backupReminderDays, min: 1, max: 90, suffix: "days" })}
        </div>
      </div>
      <div class="form-section">
        <h3>Preview</h3>
        <div id="lang-examples">${examples(prefs)}</div>
      </div>
    </div>
    <div class="card-foot"><button type="submit" class="btn btn-primary">Save preferences</button></div>
  </form>`);
    const form = el2.querySelector("#lang-form");
    const read = () => {
      const d = formData(form);
      return {
        ...prefs,
        defaultLanguage: d.defaultLanguage,
        bnNumerals: d.bnNumerals,
        defaultCurrency: d.defaultCurrency,
        dateFormat: d.dateFormat,
        quotationValidityDays: Number(d.quotationValidityDays),
        invoiceDueDays: Number(d.invoiceDueDays),
        backupReminderDays: Number(d.backupReminderDays),
        bnTitles: { quotation: d.bnTitle_quotation, invoice: d.bnTitle_invoice, receipt: d.bnTitle_receipt }
      };
    };
    const schema = {
      quotationValidityDays: [rules.range(1, 365, "Validity")],
      invoiceDueDays: [rules.range(0, 365, "Due days")],
      backupReminderDays: [rules.range(1, 90, "Reminder")]
    };
    form.addEventListener("input", () => {
      ctx.markDirty();
      mount(el2.querySelector("#lang-examples"), examples(read()));
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!validateForm(form, schema)) return;
      const next = read();
      await savePreferences(next);
      setLastLanguage(next.defaultLanguage);
      ctx.markClean();
      toast("Language and document preferences saved.");
    });
  }

  // js/modules/settings/numbering.js
  var numbering_exports = {};
  __export(numbering_exports, {
    render: () => render7
  });

  // js/numbering.js
  async function getNumberingConfig() {
    const saved = await getSetting("numbering", null);
    const def = defaultNumbering();
    if (!saved) return def;
    return Object.fromEntries(Object.keys(def).map((k) => [k, { ...def[k], ...saved[k] || {} }]));
  }
  function formatNumber2(cfg, seq, date2 = /* @__PURE__ */ new Date()) {
    const yyyy = String(date2.getFullYear());
    const mm = String(date2.getMonth() + 1).padStart(2, "0");
    const fmt = cfg.format || "{PREFIX}-{YYYY}-{SEQ}";
    return fmt.replace(/\{PREFIX\}/g, sanitizePrefix(cfg.prefix)).replace(/\{YYYY\}/g, yyyy).replace(/\{YY\}/g, yyyy.slice(2)).replace(/\{MM\}/g, mm).replace(/\{SEQ\}/g, String(seq).padStart(Math.min(Math.max(Number(cfg.digits) || 3, 1), 8), "0"));
  }
  function sanitizePrefix(p) {
    return String(p || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
  }
  function counterKey(type, cfg, date2) {
    return cfg.yearlyReset ? `num:${type}:${date2.getFullYear()}` : `num:${type}`;
  }
  async function peekNextNumber(type, date2 = /* @__PURE__ */ new Date()) {
    const all = await getNumberingConfig();
    const cfg = all[type];
    const key = counterKey(type, cfg, date2);
    const row = await transaction(["counters"], "readonly", (tx) => req(tx.objectStore("counters").get(key)));
    return formatNumber2(cfg, (row ? row.value : 0) + 1, date2);
  }
  async function takeNextNumber(type, date2 = /* @__PURE__ */ new Date()) {
    const all = await getNumberingConfig();
    const cfg = all[type];
    const key = counterKey(type, cfg, date2);
    return transaction(["counters", "documents"], "readwrite", async (tx) => {
      const counters = tx.objectStore("counters");
      const byNumber = tx.objectStore("documents").index("number");
      const row = await req(counters.get(key)) || { key, value: 0 };
      let candidate;
      for (let guard = 0; guard < 1e4; guard++) {
        row.value += 1;
        candidate = formatNumber2(cfg, row.value, date2);
        const clash = await req(byNumber.getKey(candidate));
        if (clash === void 0) break;
      }
      await req(counters.put(row));
      return candidate;
    });
  }

  // js/modules/settings/numbering.js
  async function currentSeq(type, cfg) {
    const y = (/* @__PURE__ */ new Date()).getFullYear();
    const key = cfg.yearlyReset ? `num:${type}:${y}` : `num:${type}`;
    const row = await transaction(["counters"], "readonly", (tx) => req(tx.objectStore("counters").get(key)));
    return row ? row.value : 0;
  }
  async function render7(el2, ctx) {
    const cfg = await getNumbering();
    const seqs = {};
    for (const t2 of DOC_TYPES) seqs[t2] = await currentSeq(t2, cfg[t2]);
    const nexts = {};
    for (const t2 of DOC_TYPES) nexts[t2] = await peekNextNumber(t2);
    mount(el2, html`
  <div class="alert" style="margin-bottom:16px">${icon("info")}<div>Numbers are reserved the moment a document is first saved and are never reused, even if that draft is deleted. Changing the format affects new documents only.</div></div>
  <form class="card" id="num-form" novalidate>
    <div class="card-body">
      ${DOC_TYPES.map((t2) => html`
      <div class="form-section">
        <div class="row" style="justify-content:space-between"><h3>${DOC_TYPE_LABELS[t2]}</h3><span class="badge badge-primary">Next: <strong data-next="${t2}" style="margin-left:4px">${nexts[t2]}</strong></span></div>
        <div class="form-grid form-grid-3" style="margin-top:12px">
          ${textField({ name: `${t2}_prefix`, label: "Prefix", value: cfg[t2].prefix, required: true })}
          ${textField({ name: `${t2}_format`, label: "Format", value: cfg[t2].format, hint: "Tokens: {PREFIX} {YYYY} {YY} {MM} {SEQ}" })}
          ${numberField({ name: `${t2}_digits`, label: "Sequence digits", value: cfg[t2].digits, min: 1, max: 8 })}
        </div>
        <div style="margin-top:12px">${checkField({ name: `${t2}_yearlyReset`, label: "Start again from 001 each calendar year", checked: cfg[t2].yearlyReset })}</div>
      </div>`)}
    </div>
    <div class="card-foot"><button type="submit" class="btn btn-primary">Save numbering</button></div>
  </form>`);
    const form = el2.querySelector("#num-form");
    const read = () => {
      const d = formData(form);
      return Object.fromEntries(DOC_TYPES.map((t2) => [t2, {
        prefix: sanitizePrefix(d[`${t2}_prefix`]),
        format: d[`${t2}_format`].trim() || "{PREFIX}-{YYYY}-{SEQ}",
        digits: Number(d[`${t2}_digits`]) || 3,
        yearlyReset: d[`${t2}_yearlyReset`]
      }]));
    };
    form.addEventListener("input", () => {
      ctx.markDirty();
      const next = read();
      DOC_TYPES.forEach((t2) => {
        const sameCounter = next[t2].yearlyReset === cfg[t2].yearlyReset;
        form.querySelector(`[data-next=${t2}]`).textContent = formatNumber2(next[t2], (sameCounter ? seqs[t2] : 0) + 1);
      });
    });
    const schema = {};
    DOC_TYPES.forEach((t2) => {
      schema[`${t2}_prefix`] = [rules.prefix()];
      schema[`${t2}_format`] = [rules.numberFormat()];
      schema[`${t2}_digits`] = [rules.range(1, 8, "Digits")];
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!validateForm(form, schema)) return;
      const next = read();
      const prefixes = DOC_TYPES.map((t2) => next[t2].prefix);
      if (new Set(prefixes).size !== prefixes.length) {
        toast("Each document type needs a different prefix.", "warning");
        return;
      }
      await saveNumbering(next);
      ctx.markClean();
      toast("Numbering saved.");
      render7(el2, ctx);
    });
  }

  // js/modules/settings.js
  var TABS = [
    { id: "profile", label: "Business Profile", icon: "user", mod: profile_exports },
    { id: "payments", label: "Payment Settings", icon: "wallet", mod: payment_methods_exports },
    { id: "design", label: "Design & Branding", icon: "palette", mod: design_exports },
    { id: "language", label: "Language & Documents", icon: "language", mod: language_exports },
    { id: "numbering", label: "Numbering", icon: "hash", mod: numbering_exports }
  ];
  async function render8(view, params) {
    const tab = TABS.find((t2) => t2.id === params.tab) || TABS[0];
    mount(view, html`
    <div class="page-head"><div><h1>Settings</h1><p>These values fill new documents automatically. Issued documents keep the values they were issued with.</p></div></div>
    <nav class="tabs" aria-label="Settings sections">
      ${TABS.map((t2) => html`<a href="#/settings/${t2.id}" class="${t2.id === tab.id ? "active" : ""}" ${t2.id === tab.id ? raw('aria-current="page"') : ""}>${t2.label}</a>`)}
    </nav>
    <div id="settings-tab"></div>`);
    const ctx = {
      dirty: false,
      markDirty() {
        ctx.dirty = true;
      },
      markClean() {
        ctx.dirty = false;
      }
    };
    setLeaveGuard(async () => {
      if (!ctx.dirty) return true;
      return confirmDialog({ title: "Leave without saving?", message: "You have unsaved changes on this page. If you leave now they will be lost.", confirmLabel: "Leave without saving", danger: true, cancelLabel: "Stay on page" });
    });
    const beforeUnload = (e) => {
      if (ctx.dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    const cleanup = await tab.mod.render(view.querySelector("#settings-tab"), ctx);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (typeof cleanup === "function") cleanup();
    };
  }

  // js/backup-compare.js
  var KEY_OF = { settings: "key", clients: "id", services: "id", documents: "id", payments: "id", counters: "key", audit: "seq" };
  var COMPARED_STORES = ["clients", "services", "documents", "payments", "settings"];
  var IGNORED_SETTINGS = /* @__PURE__ */ new Set(["lastBackupAt"]);
  var relevant = (s, rows) => s === "settings" ? (rows || []).filter((r) => !IGNORED_SETTINGS.has(r.key)) : rows || [];
  function hashString(str, seed = 0) {
    let h1 = 3735928559 ^ seed, h2 = 1103547991 ^ seed;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ h1 >>> 16, 2246822507) ^ Math.imul(h2 ^ h2 >>> 13, 3266489909);
    h2 = Math.imul(h2 ^ h2 >>> 16, 2246822507) ^ Math.imul(h1 ^ h1 >>> 13, 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
  }
  function backupChecksum(data) {
    return hashString(JSON.stringify(data));
  }
  function sameRecord(a, b) {
    return stable(a) === stable(b);
  }
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (v && typeof v === "object") return "{" + Object.keys(v).sort().filter((k) => v[k] !== void 0).map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
    return JSON.stringify(v);
  }
  function recordLabel(store, r) {
    if (store === "documents") return r.number ? `${r.number}` : `draft ${r.id}`;
    if (store === "clients") return `${r.name || ""} (${r.id})`;
    if (store === "services") return `${r.nameEn || r.nameBn || ""} (${r.id})`;
    if (store === "settings") return `setting \u201C${r.key}\u201D`;
    return String(r[KEY_OF[store]]);
  }
  function compareData(backupData, currentData) {
    const stores = {};
    const conflicts = [];
    for (const s of COMPARED_STORES) {
      const key = KEY_OF[s];
      const cur = new Map(relevant(s, currentData[s]).map((r) => [r[key], r]));
      const st = { incoming: 0, same: 0, added: 0, different: 0 };
      for (const r of relevant(s, backupData[s])) {
        st.incoming++;
        const here = cur.get(r[key]);
        if (!here) st.added++;
        else if (sameRecord(here, r)) st.same++;
        else {
          st.different++;
          if (s !== "settings") conflicts.push(`${recordLabel(s, r)} exists here with different content`);
        }
      }
      stores[s] = st;
    }
    const numHere = new Map((currentData.documents || []).filter((d) => d.number).map((d) => [d.number, d.id]));
    for (const d of backupData.documents || []) {
      if (d.number && numHere.has(d.number) && numHere.get(d.number) !== d.id) conflicts.push(`Document number ${d.number} is already used by a different document here`);
    }
    const identical = COMPARED_STORES.every((s) => stores[s].added === 0 && stores[s].different === 0) && COMPARED_STORES.every((s) => relevant(s, currentData[s]).length === stores[s].same);
    return { stores, identical, conflicts };
  }
  function planMerge(backupData, currentData) {
    const add2 = { settings: [], clients: [], services: [], documents: [], payments: [] };
    const skipped = [];
    const warnings = [];
    const has = (s, k) => (currentData[s] || []).some((r) => r[KEY_OF[s]] === k);
    const get2 = (s, k) => (currentData[s] || []).find((r) => r[KEY_OF[s]] === k);
    for (const s of ["settings", "clients", "services"]) {
      for (const r of relevant(s, backupData[s])) {
        const k = r[KEY_OF[s]];
        if (!has(s, k)) add2[s].push(r);
        else if (!sameRecord(get2(s, k), r) && s !== "settings") skipped.push(`${recordLabel(s, r)}: a different record with this ID exists here (kept yours)`);
      }
    }
    const norm2 = (v) => String(v || "").trim().toLowerCase();
    for (const c of add2.clients) {
      const twin = (currentData.clients || []).find((x) => x.id !== c.id && (norm2(x.name) && norm2(x.name) === norm2(c.name) || norm2(x.email) && norm2(x.email) === norm2(c.email)));
      if (twin) warnings.push(`Client \u201C${c.name}\u201D (${c.id}) looks like \u201C${twin.name}\u201D (${twin.id}) that you already have; both will be kept.`);
    }
    const numbersHere = new Set((currentData.documents || []).map((d) => d.number).filter(Boolean));
    const docOk = (d) => {
      if (has("documents", d.id)) {
        if (!sameRecord(get2("documents", d.id), d)) skipped.push(`${recordLabel("documents", d)}: a different document with this ID exists here (kept yours)`);
        return false;
      }
      if (d.number && numbersHere.has(d.number)) {
        skipped.push(`${d.number}: this number is already used here by another document (kept yours)`);
        return false;
      }
      return true;
    };
    for (const d of (backupData.documents || []).filter((x) => x.type !== "receipt")) {
      if (docOk(d)) {
        add2.documents.push(d);
        if (d.number) numbersHere.add(d.number);
      }
    }
    const invoiceIds = new Set([...currentData.documents || [], ...add2.documents].filter((d) => d.type === "invoice").map((d) => d.id));
    for (const p of backupData.payments || []) {
      if (has("payments", p.id)) {
        if (!sameRecord(get2("payments", p.id), p)) skipped.push(`Payment ${p.id}: a different payment with this ID exists here (kept yours)`);
        continue;
      }
      if (!invoiceIds.has(p.invoiceId)) {
        skipped.push(`Payment ${p.id}: its invoice is not here and was not added`);
        continue;
      }
      add2.payments.push({ ...p });
    }
    const paymentById = new Map([...currentData.payments || [], ...add2.payments].map((p) => [p.id, p]));
    const addedPayments = new Set(add2.payments.map((p) => p.id));
    for (const r of (backupData.documents || []).filter((x) => x.type === "receipt")) {
      const pay = paymentById.get(r.paymentId);
      if (!pay) {
        if (!has("documents", r.id)) skipped.push(`${recordLabel("documents", r)}: its payment is not here`);
        continue;
      }
      if (!addedPayments.has(pay.id) && pay.receiptId && pay.receiptId !== r.id) {
        skipped.push(`${recordLabel("documents", r)}: payment ${pay.id} already has another receipt here`);
        continue;
      }
      if (docOk(r)) {
        add2.documents.push(r);
        if (r.number) numbersHere.add(r.number);
      }
    }
    const receiptIds = new Set([...currentData.documents || [], ...add2.documents].filter((d) => d.type === "receipt").map((d) => d.id));
    for (const p of add2.payments) {
      if (p.receiptId && !receiptIds.has(p.receiptId)) {
        p.receiptId = null;
        warnings.push(`Payment ${p.id} was added without its receipt; you can create the receipt again from the payment.`);
      }
    }
    const counters = [];
    const curCounters = new Map((currentData.counters || []).map((c) => [c.key, c.value]));
    for (const c of backupData.counters || []) {
      const here = curCounters.get(c.key);
      if (here === void 0 || Number(c.value) > Number(here)) counters.push({ ...c, value: Math.max(Number(c.value) || 0, Number(here) || 0) });
    }
    return { add: add2, counters, skipped, warnings };
  }

  // js/backup.js
  var BACKUP_FORMAT = "zubayya-bds-backup";
  var BACKUP_FORMAT_VERSION = 2;
  async function buildBackup() {
    const data = {};
    for (const s of STORES) data[s] = await getAll(s);
    const counts = Object.fromEntries(STORES.map((s) => [s, data[s].length]));
    return {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_FORMAT_VERSION,
      checksum: backupChecksum(data),
      appVersion: APP_VERSION,
      database: DB_NAME,
      schemaVersion: DB_VERSION,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      counts,
      data
    };
  }
  async function exportBackup(label = "") {
    const backup = await buildBackup();
    const json = JSON.stringify(backup, null, 1);
    const blob = new Blob([json], { type: "application/json" });
    const time = (/* @__PURE__ */ new Date()).toTimeString().slice(0, 5).replace(":", "");
    const name = `BDS-Backup-${todayISO()}-${time}${label ? "-" + label : ""}.json`;
    const saved = await downloadBlob(blob, name);
    if (!saved) throw new Error("The backup download was cancelled.");
    await setSetting("lastBackupAt", backup.createdAt);
    await logAudit("backup.export", { label: `Backup downloaded (${name})` });
    return { name, size: blob.size, counts: backup.counts };
  }
  function validateBackup(b) {
    const errors = [];
    const warnings = [];
    if (!b || typeof b !== "object") return { ok: false, errors: ["The file is not a valid backup."], warnings };
    if (b.format !== BACKUP_FORMAT) errors.push("This file is not a Business Document Studio backup.");
    if (typeof b.formatVersion === "number" && b.formatVersion > BACKUP_FORMAT_VERSION) errors.push("The backup was made by a newer version of the app. Update the app first.");
    if (typeof b.schemaVersion !== "number") errors.push("The backup has no schema version.");
    else if (b.schemaVersion > DB_VERSION) errors.push(`The backup was made by a newer version of the app (schema ${b.schemaVersion}). Update the app first.`);
    if (!b.data || typeof b.data !== "object") errors.push("The backup contains no data section.");
    if (errors.length) return { ok: false, errors, warnings };
    if (b.checksum) {
      if (backupChecksum(b.data) !== b.checksum) errors.push("The file was changed or damaged after it was made (its check value does not match). Use an untouched copy of the backup.");
    } else warnings.push("This backup was made by an older version and has no check value, so damage to the file cannot be detected. It was checked record by record instead.");
    if (errors.length) return { ok: false, errors, warnings };
    const d = b.data;
    for (const s of STORES) {
      if (d[s] === void 0) {
        d[s] = [];
        warnings.push(`No \u201C${s}\u201D section; it will be empty.`);
      }
      if (!Array.isArray(d[s])) errors.push(`The \u201C${s}\u201D section is damaged.`);
    }
    if (errors.length) return { ok: false, errors, warnings };
    const keyOf = KEY_OF;
    for (const s of STORES) {
      const seen = /* @__PURE__ */ new Set();
      d[s].forEach((row, i) => {
        const k = row && row[keyOf[s]];
        if (k === void 0 || k === null || k === "") {
          if (s !== "audit") errors.push(`${s}: record ${i + 1} has no ${keyOf[s]}.`);
          return;
        }
        if (seen.has(k)) errors.push(`${s}: \u201C${k}\u201D appears twice.`);
        seen.add(k);
      });
    }
    const numbers = /* @__PURE__ */ new Set();
    d.documents.forEach((doc) => {
      if (!["quotation", "invoice", "receipt"].includes(doc.type)) errors.push(`Document ${doc.id} has an unknown type.`);
      if (doc.number) {
        if (numbers.has(doc.number)) errors.push(`Document number ${doc.number} is used twice.`);
        numbers.add(doc.number);
      }
    });
    const docIds = new Set(d.documents.map((x) => x.id));
    const invoiceIds = new Set(d.documents.filter((x) => x.type === "invoice").map((x) => x.id));
    const paymentIds = new Set(d.payments.map((p) => p.id));
    const clientIds = new Set(d.clients.map((c) => c.id));
    d.payments.forEach((p) => {
      if (!invoiceIds.has(p.invoiceId)) errors.push(`Payment ${p.id} points to an invoice that is not in the backup.`);
      if (!Number.isInteger(p.amount) || p.amount <= 0) errors.push(`Payment ${p.id} has an invalid amount.`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date || "")) errors.push(`Payment ${p.id} has an invalid date.`);
    });
    d.documents.forEach((doc) => {
      const name = doc.number || doc.id;
      if (doc.type !== "receipt" && !Array.isArray(doc.items)) errors.push(`${name}: its list of services is missing.`);
      (doc.items || []).forEach((it, i) => {
        if (!Number.isFinite(Number(it.unitPrice)) || !Number.isFinite(Number(it.quantity))) errors.push(`${name}: line ${i + 1} has an invalid price or quantity.`);
      });
      if (doc.type === "receipt" && !Number.isInteger(doc.amount)) errors.push(`${name}: invalid amount.`);
      if (doc.issueDate && !/^\d{4}-\d{2}-\d{2}$/.test(doc.issueDate)) errors.push(`${name}: invalid issue date.`);
    });
    d.counters.forEach((c) => {
      if (!Number.isFinite(Number(c.value))) errors.push(`Counter ${c.key} has an invalid value.`);
    });
    d.documents.filter((x) => x.type === "receipt").forEach((r) => {
      if (!paymentIds.has(r.paymentId)) errors.push(`Receipt ${r.number || r.id} has no matching payment record.`);
    });
    d.documents.forEach((doc) => {
      if (doc.clientId && !clientIds.has(doc.clientId)) warnings.push(`${doc.number || doc.id}: its client record is missing (the client details saved in the document are kept).`);
      if (doc.quotationId && !docIds.has(doc.quotationId)) warnings.push(`${doc.number || doc.id}: linked quotation is missing.`);
    });
    const counts = Object.fromEntries(STORES.map((s) => [s, d[s].length]));
    return { ok: errors.length === 0, errors: errors.slice(0, 30), warnings: warnings.slice(0, 30), counts };
  }
  var BACKUP_MIGRATIONS = [];
  function migrateBackup(b) {
    let v = b.schemaVersion || 1;
    while (v < DB_VERSION) {
      BACKUP_MIGRATIONS[v - 1](b);
      v++;
    }
    b.schemaVersion = DB_VERSION;
    return b;
  }
  async function restoreBackup(b) {
    const data = migrateBackup(b).data;
    await transaction(STORES, "readwrite", async (tx) => {
      for (const s of STORES) {
        const store = tx.objectStore(s);
        await req(store.clear());
        for (const row of data[s]) await req(store.put(row));
      }
    });
    await logAudit("backup.restore", { label: `Backup restored, all data replaced (backup created ${String(b.createdAt || "").slice(0, 10)})` });
    notifyChange("*");
    const expected = Object.fromEntries(STORES.map((st) => [st, data[st].length]));
    expected.audit += 1;
    await verifyCounts(expected);
  }
  async function readAllData() {
    const out = {};
    for (const st of STORES) out[st] = await getAll(st);
    return out;
  }
  async function mergeBackup(b) {
    const data = migrateBackup(b).data;
    const current2 = await readAllData();
    const plan = planMerge(data, current2);
    await transaction(["settings", "clients", "services", "documents", "payments", "counters"], "readwrite", async (tx) => {
      for (const [st, rows] of Object.entries(plan.add)) {
        const store = tx.objectStore(st);
        for (const row of rows) await req(store.add(row));
      }
      const counters = tx.objectStore("counters");
      for (const c of plan.counters) await req(counters.put(c));
    });
    const n = Object.values(plan.add).reduce((a, r) => a + r.length, 0);
    await logAudit("backup.merge", { label: `Backup merged: ${n} new records added, ${plan.skipped.length} skipped (backup created ${String(b.createdAt || "").slice(0, 10)})` });
    notifyChange("*");
    const expected = Object.fromEntries(["clients", "services", "documents", "payments"].map((st) => [st, current2[st].length + plan.add[st].length]));
    await verifyCounts(expected);
    return plan;
  }
  async function verifyCounts(expected) {
    const now = await storeCounts();
    const off = Object.entries(expected).filter(([st, n]) => now[st] !== n);
    if (off.length) throw new Error(`The restore finished, but the record counts do not match (${off.map(([st, n]) => `${st}: expected ${n}, found ${now[st]}`).join("; ")}). Restore the backup that was downloaded before the restore.`);
  }
  function pickFile() {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/json,.json";
      input.onchange = () => resolve(input.files[0] || null);
      input.click();
    });
  }
  var STORE_LABEL = { clients: "Clients", services: "Services", documents: "Documents", payments: "Payments", settings: "Settings" };
  function compareTable(cmp, current2) {
    return html`<div class="table-wrap"><table class="table">
    <thead><tr><th>Records</th><th class="right">In the file</th><th class="right">Here now</th><th class="right">New</th><th class="right">Same as here</th><th class="right">Different</th></tr></thead>
    <tbody>${Object.entries(cmp.stores).map(([st, c]) => html`<tr><td>${STORE_LABEL[st]}</td><td class="right num">${c.incoming}</td><td class="right num">${current2[st].length}</td><td class="right num">${c.added}</td><td class="right num">${c.same}</td><td class="right num" style="${c.different ? "color:var(--c-warning-text,#8a5a00);font-weight:600" : ""}">${c.different}</td></tr>`)}</tbody>
  </table></div>`;
  }
  var list = (items, max = 8) => html`<ul style="margin:4px 0 0;padding-left:18px">${items.slice(0, max).map((w) => html`<li>${w}</li>`)}${items.length > max ? html`<li>… and ${items.length - max} more</li>` : ""}</ul>`;
  async function restoreFromFile({ fromWizard = false } = {}) {
    const file = await pickFile();
    if (!file) return false;
    let parsed;
    try {
      if (file.size > 200 * 1024 * 1024) throw new Error("too large");
      parsed = JSON.parse(await file.text());
    } catch (_) {
      toast("This file could not be read as a backup (it is not a valid backup file).", "error");
      return false;
    }
    const v = validateBackup(parsed);
    if (!v.ok) {
      await modal({
        title: "This backup cannot be imported",
        body: html`<div class="alert alert-error" style="margin-bottom:12px">Nothing was changed. The file has these problems:</div>${list(v.errors, 30)}`,
        actions: [{ label: "Close", value: true, kind: "primary" }]
      });
      return false;
    }
    const current2 = await readAllData();
    const cmp = compareData(parsed.data, current2);
    const hasData = ["documents", "clients", "payments", "services"].some((st) => current2[st].length > 0);
    const created = parsed.createdAt ? new Date(parsed.createdAt).toLocaleString("en-GB") : "unknown date";
    if (hasData && cmp.identical) {
      await modal({
        title: "This backup is already here",
        body: html`<p>The backup from <strong>${created}</strong> contains exactly the clients, services, documents, payments and settings that are stored now. There is nothing to restore, so nothing was changed.</p>`,
        actions: [{ label: "OK", value: true, kind: "primary" }]
      });
      return false;
    }
    const plan = hasData ? planMerge(parsed.data, current2) : null;
    const newCount = plan ? Object.values(plan.add).reduce((a, r) => a + r.length, 0) : 0;
    const choice = await modal({
      title: "Restore this backup?",
      size: "lg",
      body: html`
      <p>Backup made on <strong>${created}</strong> by app version ${parsed.appVersion || "unknown"} (database schema ${parsed.schemaVersion}${parsed.schemaVersion < DB_VERSION ? ", will be upgraded" : ""}).</p>
      ${compareTable(cmp, current2)}
      ${v.warnings.length ? html`<div class="alert alert-info" style="margin-top:12px"><div><strong>Notes from the check:</strong>${list(v.warnings)}</div></div>` : ""}
      ${hasData ? html`
        ${cmp.conflicts.length ? html`<div class="alert alert-warning" style="margin-top:12px"><div><strong>${cmp.conflicts.length} record${cmp.conflicts.length === 1 ? "" : "s"} differ from what is stored here:</strong>${list(cmp.conflicts)}</div></div>` : ""}
        ${plan.warnings.length ? html`<div class="alert alert-warning" style="margin-top:12px"><div><strong>Possible duplicates:</strong>${list(plan.warnings)}</div></div>` : ""}
        <div class="restore-choices">
          <div><strong>Add new records only</strong><p class="small muted">Adds the ${newCount} record${newCount === 1 ? "" : "s"} that are not here yet. Nothing you have now is changed or removed; records that differ keep your current version.${plan.skipped.length ? ` ${plan.skipped.length} record${plan.skipped.length === 1 ? " is" : "s are"} skipped.` : ""}</p></div>
          <div><strong>Replace all data</strong><p class="small muted">Everything here is replaced by the backup. A backup of your current data is downloaded first, and you will be asked to type REPLACE.</p></div>
        </div>` : html`<p style="margin-top:12px">There is no data here yet, so the backup is simply loaded.</p>`}`,
      actions: hasData ? [{ label: "Cancel", value: null }, { label: "Replace all data\u2026", value: "replace", kind: "danger" }, ...newCount ? [{ label: `Add ${newCount} new record${newCount === 1 ? "" : "s"}`, value: "merge", kind: "primary" }] : []] : [{ label: "Cancel", value: null }, { label: "Restore backup", value: "replace", kind: "primary" }]
    });
    if (!choice) return false;
    if (choice === "merge") {
      try {
        const done = await mergeBackup(parsed);
        const n = Object.values(done.add).reduce((a, r) => a + r.length, 0);
        await modal({
          title: "Backup merged",
          body: html`<p>${n} new record${n === 1 ? " was" : "s were"} added. Nothing that was already here was changed.</p>
          ${done.skipped.length ? html`<div class="alert alert-warning"><div><strong>Skipped:</strong>${list(done.skipped, 15)}</div></div>` : ""}`,
          actions: [{ label: "OK", value: true, kind: "primary" }]
        });
        return true;
      } catch (e) {
        toast("The merge failed and nothing was changed: " + e.message, "error");
        return false;
      }
    }
    if (hasData) {
      const ok = await typedConfirm({ title: "Replace all data?", message: "All clients, services, documents, payments and settings in this browser will be replaced by the backup. A backup of the current data is downloaded first.", word: "REPLACE", confirmLabel: "Replace all data" });
      if (!ok) return false;
      if (!fromWizard) {
        try {
          await exportBackup("before-restore");
        } catch (e) {
          toast("The safety backup of your current data could not be saved, so nothing was replaced: " + e.message, "error");
          return false;
        }
      }
    }
    try {
      await restoreBackup(parsed);
    } catch (e) {
      toast("Restore failed: " + e.message, "error");
      return false;
    }
    toast("Backup restored and checked.");
    return true;
  }
  async function clearAllData() {
    const offer = await modal({
      title: "Clear all data?",
      body: html`<p>This permanently deletes every client, service, document, payment and setting stored in this browser. It cannot be undone.</p><p>Download a backup first so you can restore it later.</p>`,
      actions: [{ label: "Cancel", value: null }, { label: "Continue without backup", value: "skip", kind: "danger" }, { label: "Download backup and continue", value: "backup", kind: "primary" }]
    });
    if (!offer) return false;
    if (offer === "backup") await exportBackup("before-clear");
    const ok = await typedConfirm({ title: "Final confirmation", message: "All Business Document Studio data in this browser will be deleted.", word: "DELETE", confirmLabel: "Delete everything" });
    if (!ok) return false;
    await clearAllStores();
    try {
      Object.keys(localStorage).filter((k) => k.startsWith("bds.")).forEach((k) => localStorage.removeItem(k));
    } catch (_) {
    }
    return true;
  }
  async function clearAllStores() {
    await transaction(STORES, "readwrite", async (tx) => {
      for (const s of STORES) await req(tx.objectStore(s).clear());
    });
  }

  // js/modules/setup-wizard.js
  var STEPS = 4;
  function run(root) {
    return new Promise((resolve) => {
      let step = 0;
      const state = {};
      async function draw() {
        const profile = state.profile || await getProfile();
        const prefs = state.prefs || await getPreferences();
        const numbering = state.numbering || await getNumbering();
        state.profile = profile;
        state.prefs = prefs;
        state.numbering = numbering;
        const bars = html`<div class="wizard-steps" aria-hidden="true">${Array.from({ length: STEPS }, (_, i) => html`<div class="wizard-step ${i <= step ? "done" : ""}"></div>`)}</div>`;
        let body;
        if (step === 0) {
          body = html`
          <div class="wizard-head"><div class="kicker">Step 1 of ${STEPS} · Welcome</div><h1>Set up your Business Document Studio</h1>
          <p class="muted" style="margin-top:6px">A few details now save typing on every quotation, invoice and receipt. Everything stays on this computer and can be changed later in Settings.</p></div>
          <form id="wiz-form" novalidate><div class="form-grid">
            ${textField({ name: "fullName", label: "Full name", value: profile.fullName, required: true })}
            ${textField({ name: "brandName", label: "Brand name", value: profile.brandName, required: true })}
            ${textField({ name: "title", label: "Professional title", value: profile.title, cls: "span-2" })}
            ${textField({ name: "email", label: "Email", type: "email", value: profile.email })}
            ${textField({ name: "phone", label: "Phone", type: "tel", value: profile.phone })}
            ${textField({ name: "whatsapp", label: "WhatsApp", type: "tel", value: profile.whatsapp })}
            ${textField({ name: "website", label: "Website", value: profile.website })}
            ${textArea({ name: "address", label: "Business address", value: profile.address, rows: 2, cls: "span-2" })}
          </div></form>
          <p class="small muted" style="margin-top:16px">Moving from another computer? <button type="button" class="btn btn-ghost btn-sm" data-act="restore">${icon("upload")} Restore a backup instead</button></p>`;
        } else if (step === 1) {
          body = html`
          <div class="wizard-head"><div class="kicker">Step 2 of ${STEPS} · Payments</div><h1>Add a payment method</h1>
          <p class="muted" style="margin-top:6px">Optional. You can add bank, bKash, Nagad, Rocket and custom methods later in Payment Settings.</p></div>
          <form id="wiz-form" novalidate><div class="stack" style="gap:16px">
            ${segmented({ name: "pmType", label: "Method", value: state.pmType || "skip", options: { skip: "Skip for now", bkash: "bKash", nagad: "Nagad", rocket: "Rocket", bank: "Bank Transfer" } })}
            <div class="form-grid" id="pm-fields"></div>
          </div></form>`;
        } else if (step === 2) {
          body = html`
          <div class="wizard-head"><div class="kicker">Step 3 of ${STEPS} · Documents</div><h1>Document preferences</h1>
          <p class="muted" style="margin-top:6px">Defaults for new documents. Every document still has its own language selector.</p></div>
          <form id="wiz-form" novalidate><div class="stack" style="gap:16px">
            ${segmented({ name: "defaultLanguage", label: "Default document language", value: prefs.defaultLanguage, options: { en: "English", bn: "\u09AC\u09BE\u0982\u09B2\u09BE" } })}
            <div class="form-grid form-grid-3">
              ${selectField({ name: "defaultCurrency", label: "Currency", value: prefs.defaultCurrency, options: Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} (${c.symbol})` })) })}
              ${textField({ name: "qPrefix", label: "Quotation prefix", value: numbering.quotation.prefix, hint: "QT-2026-001" })}
              ${textField({ name: "iPrefix", label: "Invoice prefix", value: numbering.invoice.prefix, hint: "INV-2026-001" })}
              ${textField({ name: "rPrefix", label: "Receipt prefix", value: numbering.receipt.prefix, hint: "RC-2026-001" })}
            </div>
          </div></form>`;
        } else {
          body = html`
          <div class="wizard-head"><div class="kicker">Step 4 of ${STEPS} · Finish</div><h1>Almost ready</h1></div>
          <form id="wiz-form" novalidate><div class="stack" style="gap:16px">
            ${switchField({ name: "starter", label: "Add 8 starter services to my service library", checked: state.starter !== false, hint: "Talking Head Video Editing, Motion Graphics, Social Media Content Design, Video Advertisement, Content Strategy, Social Media Management, UGC / Product Presentation, Multimedia Production. Bangla and English names included; set your own prices later." })}
            <div class="alert">${icon("info")}<div>Your data is saved in this browser on this computer, not online. Make a backup regularly from <strong>Backup & Restore</strong> and keep the file in Google Drive or OneDrive.</div></div>
          </div></form>`;
        }
        mount(root, html`<div class="fullpage"><div class="card wizard">
        <div class="card-body">${bars}${body}</div>
        <div class="card-foot" style="justify-content:space-between">
          ${step > 0 ? html`<button type="button" class="btn" data-act="back">Back</button>` : html`<span></span>`}
          <button type="button" class="btn btn-primary" data-act="next">${step === STEPS - 1 ? "Open my studio" : raw("Continue")} ${icon("arrowRight")}</button>
        </div>
      </div></div>`);
        const form = root.querySelector("#wiz-form");
        if (step === 1) bindPaymentStep(form);
        root.querySelector("[data-act=next]").addEventListener("click", next);
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          next();
        });
        root.querySelector("[data-act=back]")?.addEventListener("click", () => {
          step--;
          draw();
        });
        root.querySelector("[data-act=restore]")?.addEventListener("click", async () => {
          const ok = await restoreFromFile({ fromWizard: true });
          if (ok) {
            location.reload();
          }
        });
        const first = form.querySelector("input:not([type=radio]), select");
        if (first) first.focus();
      }
      function bindPaymentStep(form) {
        const fieldsEl = form.querySelector("#pm-fields");
        const show = () => {
          const type = form.querySelector("input[name=pmType]:checked").value;
          state.pmType = type;
          if (type === "skip") {
            fieldsEl.innerHTML = "";
            return;
          }
          const d = state.pm || {};
          mount(fieldsEl, type === "bank" ? html`${textField({ name: "accountHolder", label: "Account holder name", value: d.accountHolder || state.profile.fullName, required: true })}
                 ${textField({ name: "bankName", label: "Bank name", value: d.bankName, required: true })}
                 ${textField({ name: "branch", label: "Branch", value: d.branch })}
                 ${textField({ name: "accountNumber", label: "Account number", value: d.accountNumber, required: true })}
                 ${textField({ name: "routingNumber", label: "Routing number", value: d.routingNumber })}` : html`${textField({ name: "mobileNumber", label: "Mobile banking number", type: "tel", value: d.mobileNumber, required: true })}
                 ${textField({ name: "accountHolder", label: "Account holder name", value: d.accountHolder || state.profile.fullName })}
                 ${segmented({ name: "walletType", label: "Account type", value: d.walletType || "Personal", options: { Personal: "Personal", Merchant: "Merchant" } })}`);
        };
        form.querySelectorAll("input[name=pmType]").forEach((r) => r.addEventListener("change", show));
        show();
      }
      async function next() {
        const form = root.querySelector("#wiz-form");
        const d = formData(form);
        if (step === 0) {
          if (!validateForm(form, PROFILE_SCHEMA)) return;
          Object.assign(state.profile, Object.fromEntries(Object.entries(d).map(([k, v]) => [k, String(v).trim()])));
        } else if (step === 1) {
          if (d.pmType !== "skip") {
            const schema = d.pmType === "bank" ? { accountHolder: [rules.required("Account holder")], bankName: [rules.required("Bank name")], accountNumber: [rules.required("Account number")] } : { mobileNumber: [rules.required("Mobile number"), rules.phone()] };
            if (!validateForm(form, schema)) return;
            state.pm = { ...d };
          } else state.pm = null;
        } else if (step === 2) {
          const schema = { qPrefix: [rules.prefix()], iPrefix: [rules.prefix()], rPrefix: [rules.prefix()] };
          if (!validateForm(form, schema)) return;
          const pre = [d.qPrefix, d.iPrefix, d.rPrefix].map(sanitizePrefix);
          if (new Set(pre).size !== 3) {
            toast("Each document type needs a different prefix.", "warning");
            return;
          }
          state.prefs.defaultLanguage = d.defaultLanguage;
          state.prefs.defaultCurrency = d.defaultCurrency;
          state.numbering.quotation.prefix = pre[0];
          state.numbering.invoice.prefix = pre[1];
          state.numbering.receipt.prefix = pre[2];
        } else {
          state.starter = d.starter;
          await finish();
          return;
        }
        step++;
        draw();
      }
      async function finish() {
        await saveProfile(state.profile);
        await savePreferences(state.prefs);
        await saveNumbering(state.numbering);
        setLastLanguage(state.prefs.defaultLanguage);
        if (state.pm) {
          const m = { ...newPaymentMethod(state.pmType), ...state.pm };
          delete m.pmType;
          const list2 = await getPaymentMethods();
          list2.push(m);
          await savePaymentMethods(list2);
        }
        if (state.starter) {
          for (const s of STARTER_SERVICES) {
            const id = await nextId("SV");
            const now = (/* @__PURE__ */ new Date()).toISOString();
            await put("services", {
              id,
              nameEn: s.nameEn,
              nameBn: s.nameBn,
              description: "",
              category: s.category,
              rate: 0,
              unit: s.unit,
              currency: state.prefs.defaultCurrency,
              notes: "",
              archived: false,
              createdAt: now,
              updatedAt: now
            });
          }
        }
        await requestPersistence();
        await markSetupComplete();
        await logAudit("setup.complete", { label: "Studio set up" });
        resolve();
      }
      draw();
    });
  }

  // js/modules/backup-page.js
  function bytes(n) {
    if (n == null) return "unknown";
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }
  async function render9(view) {
    const [counts, st, last, prefs] = await Promise.all([storeCounts(), storageStatus(), getSetting("lastBackupAt", null), getPreferences()]);
    const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 864e5) : null;
    const overdue = days === null || days > prefs.backupReminderDays;
    mount(view, html`
    <div class="page-head"><div><h1>Backup & Restore</h1><p>Your data lives only in this browser. A backup file is the way to move it or keep it safe.</p></div></div>

    ${overdue ? html`<div class="alert alert-warning" style="margin-bottom:20px">${icon("alert")}<div>${last ? `Your last backup was ${days} days ago.` : "You have not made a backup yet."} Download one now and keep it in Google Drive or OneDrive.</div></div>` : ""}

    <div class="grid-2">
      <section class="card">
        <div class="card-head"><h2>Back up</h2></div>
        <div class="card-body">
          <p>Downloads one JSON file with every client, service, document, payment and setting.</p>
          <p class="muted small">Last backup: <strong>${last ? new Date(last).toLocaleString("en-GB") : "never"}</strong></p>
          <button type="button" class="btn btn-primary" data-act="export">${icon("download")} Export full backup</button>
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>Restore</h2></div>
        <div class="card-body">
          <p>Checks the file first (format, version, check value and links between records) and compares it with your current data. Then you choose:</p>
          <ul class="small" style="margin:0 0 12px;padding-left:18px"><li><strong>Add new records only</strong>: nothing you have now is changed.</li><li><strong>Replace all data</strong>: a backup of your current data is downloaded first, and you type REPLACE to confirm.</li></ul>
          <p class="small muted">Importing the same backup twice is recognised and changes nothing.</p>
          <button type="button" class="btn" data-act="import">${icon("upload")} Import backup file</button>
        </div>
      </section>
    </div>

    <section class="card" style="margin-top:24px">
      <div class="card-head"><h2>Storage status</h2>${st.persisted ? html`<span class="badge badge-success">Persistent storage on</span>` : html`<button type="button" class="btn btn-sm" data-act="persist">Ask browser to keep data permanently</button>`}</div>
      <div class="card-body">
        <div class="grid-3" style="gap:16px">
          <div><div class="muted small">Location</div><div>This browser (IndexedDB)</div></div>
          <div><div class="muted small">Space used</div><div>${bytes(st.usage)}</div></div>
          <div><div class="muted small">App / database version</div><div>${APP_VERSION} / schema ${DB_VERSION}</div></div>
        </div>
        <div class="table-wrap" style="margin-top:16px"><table class="table">
          <thead><tr><th>Records</th><th class="right">Count</th></tr></thead>
          <tbody>
            <tr><td>Clients</td><td class="right num">${counts.clients}</td></tr>
            <tr><td>Services</td><td class="right num">${counts.services}</td></tr>
            <tr><td>Documents (quotations, invoices, receipts)</td><td class="right num">${counts.documents}</td></tr>
            <tr><td>Payments</td><td class="right num">${counts.payments}</td></tr>
            <tr><td>Activity log entries</td><td class="right num">${counts.audit}</td></tr>
          </tbody></table></div>
      </div>
    </section>

    <section class="card" style="margin-top:24px;border-color:#EBCFD1">
      <div class="card-head"><h2 style="color:var(--c-error)">Danger zone</h2></div>
      <div class="card-body row" style="justify-content:space-between">
        <p style="margin:0">Delete all data from this browser. You will be offered a backup first.</p>
        <button type="button" class="btn btn-danger" data-act="clear">${icon("trash")} Clear all data</button>
      </div>
    </section>`);
    view.querySelector("[data-act=export]").addEventListener("click", async (e) => {
      e.currentTarget.disabled = true;
      try {
        const r = await exportBackup();
        toast(`Backup saved: ${r.name}`);
        render9(view);
      } catch (err) {
        toast("Backup failed: " + err.message, "error");
        e.currentTarget.disabled = false;
      }
    });
    view.querySelector("[data-act=import]").addEventListener("click", async () => {
      if (await restoreFromFile()) location.reload();
    });
    view.querySelector("[data-act=clear]").addEventListener("click", async () => {
      if (await clearAllData()) {
        toast("All data cleared.");
        setTimeout(() => location.reload(), 600);
      }
    });
    view.querySelector("[data-act=persist]")?.addEventListener("click", async () => {
      const ok = await requestPersistence();
      toast(ok ? "The browser will keep your data permanently." : "The browser declined for now. Chrome usually grants this after you use the app for a while or install it.", ok ? "success" : "info");
      render9(view);
    });
  }

  // js/modules/history.js
  var TYPE_ROUTE2 = { quotation: "quotations", invoice: "invoices", receipt: "receipts" };
  var TYPE_LABEL2 = { quotation: "Quotation", invoice: "Invoice", receipt: "Receipt" };
  var TYPE_ICON = { quotation: "quotation", invoice: "invoice", receipt: "receipt" };
  var STATUS_BY_TYPE = {
    quotation: ["draft", "sent", "approved", "rejected", "expired", "converted"],
    invoice: ["draft", "unpaid", "sent", "partiallyPaid", "paid", "overdue", "cancelled"],
    receipt: ["issued", "void"]
  };
  var SORTS = {
    dateDesc: "Date, newest first",
    dateAsc: "Date, oldest first",
    updated: "Last changed",
    numberAsc: "Number, A to Z",
    numberDesc: "Number, Z to A",
    amountDesc: "Amount, highest first",
    amountAsc: "Amount, lowest first",
    client: "Client name, A to Z"
  };
  var GROUPS = { none: "No grouping", client: "Client", month: "Month" };
  var DEFAULTS = { q: "", type: "", status: "", client: "", from: "", to: "", min: "", max: "", currency: "", sort: "dateDesc", group: "none" };
  async function loadHistory() {
    const [documents, payments, clients] = await Promise.all([getAll("documents"), getAll("payments"), getAll("clients")]);
    return buildIndex(documents, payments, clients);
  }
  function buildIndex(documents, payments, clients = []) {
    const byId = new Map(documents.map((d) => [d.id, d]));
    const payByInvoice = /* @__PURE__ */ new Map();
    for (const p of payments) {
      if (!payByInvoice.has(p.invoiceId)) payByInvoice.set(p.invoiceId, []);
      payByInvoice.get(p.invoiceId).push(p);
    }
    const invoicesByQuotation = /* @__PURE__ */ new Map();
    const receiptsByInvoice = /* @__PURE__ */ new Map();
    for (const d of documents) {
      if (d.type === "invoice" && d.quotationId) {
        if (!invoicesByQuotation.has(d.quotationId)) invoicesByQuotation.set(d.quotationId, []);
        invoicesByQuotation.get(d.quotationId).push(d);
      }
      if (d.type === "receipt" && d.invoiceId) {
        if (!receiptsByInvoice.has(d.invoiceId)) receiptsByInvoice.set(d.invoiceId, []);
        receiptsByInvoice.get(d.invoiceId).push(d);
      }
    }
    const clientName = new Map(clients.map((c) => [c.id, c.name]));
    const rows = documents.map((d) => {
      const pays = payByInvoice.get(d.id) || [];
      let status;
      if (d.type === "quotation") status = quotationStatus(d);
      else if (d.type === "invoice") status = invoiceStatus(d, pays);
      else status = d.status === "void" ? "void" : "issued";
      const amount = d.type === "receipt" ? d.amount || 0 : documentTotals(d).total;
      const client = (d.snapshot?.client || d.client || {}).name || clientName.get(d.clientId) || "";
      const related = [];
      if (d.type === "quotation") (invoicesByQuotation.get(d.id) || []).forEach((i) => related.push(i));
      if (d.type === "invoice") {
        if (d.quotationId && byId.get(d.quotationId)) related.push(byId.get(d.quotationId));
        (receiptsByInvoice.get(d.id) || []).forEach((r) => related.push(r));
      }
      if (d.type === "receipt" && d.invoiceId && byId.get(d.invoiceId)) related.push(byId.get(d.invoiceId));
      const searchText = [
        d.number,
        client,
        d.clientId,
        d.projectTitle,
        d.quotationNumber,
        d.invoiceNumber,
        ...(d.items || []).map((i) => i.name),
        d.payment?.transactionId,
        d.payment?.method,
        ...pays.map((p) => `${p.id} ${p.transactionId || ""} ${p.methodLabel || ""}`)
      ].filter(Boolean).join(" ").toLowerCase();
      return {
        d,
        id: d.id,
        type: d.type,
        number: d.number || "",
        status,
        amount,
        currency: d.currency || "BDT",
        client,
        clientId: d.clientId || "",
        date: d.issueDate || (d.createdAt || "").slice(0, 10),
        updatedAt: d.updatedAt || d.createdAt || "",
        paid: d.type === "invoice" ? paidAmount(pays) : null,
        related,
        searchText
      };
    });
    return { rows, byId, payByInvoice, invoicesByQuotation, receiptsByInvoice, clients };
  }
  function filterRows(rows, f) {
    const q = (f.q || "").trim().toLowerCase();
    const words = q ? q.split(/\s+/) : [];
    const min = f.min !== "" && f.min != null ? toMinor(f.min) : null;
    const max = f.max !== "" && f.max != null ? toMinor(f.max) : null;
    const out = rows.filter((r) => (!f.type || r.type === f.type) && (!f.status || r.status === f.status) && (!f.client || r.clientId === f.client) && (!f.currency || r.currency === f.currency) && (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to) && (min === null || r.amount >= min) && (max === null || r.amount <= max) && words.every((w) => r.searchText.includes(w)));
    const cmp = {
      dateDesc: (a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt),
      dateAsc: (a, b) => a.date.localeCompare(b.date) || a.updatedAt.localeCompare(b.updatedAt),
      updated: (a, b) => b.updatedAt.localeCompare(a.updatedAt),
      numberAsc: (a, b) => a.number.localeCompare(b.number, "en", { numeric: true }),
      numberDesc: (a, b) => b.number.localeCompare(a.number, "en", { numeric: true }),
      amountDesc: (a, b) => b.amount - a.amount,
      amountAsc: (a, b) => a.amount - b.amount,
      client: (a, b) => a.client.localeCompare(b.client) || b.date.localeCompare(a.date)
    }[f.sort] || ((a, b) => b.date.localeCompare(a.date));
    return out.sort(cmp);
  }
  function totalsByCurrency(rows) {
    const t2 = {};
    rows.forEach((r) => {
      if (r.status !== "void" && r.status !== "cancelled") t2[r.currency] = (t2[r.currency] || 0) + r.amount;
    });
    return t2;
  }
  var moneyList = (t2) => Object.entries(t2).map(([c, v]) => formatMoney(v, { currency: c })).join(" + ") || "\u2014";
  var statusBadge = (st) => badge(STATUS_LABEL[st] || st, STATUS_TONE[st]);
  var docLink = (d, label) => html`<a href="#/${TYPE_ROUTE2[d.type]}/${d.id}">${label || d.number || "Draft"}</a>`;
  function relatedCell(r) {
    if (!r.related.length) return html`<span class="muted small">—</span>`;
    return html`<div class="hist-related">${r.related.slice(0, 4).map((x) => html`<span class="hist-rel">${icon(TYPE_ICON[x.type])}${docLink(x)}</span>`)}${r.related.length > 4 ? html`<span class="muted small">+${r.related.length - 4} more</span>` : ""}</div>`;
  }
  function rowHtml(r) {
    const d = r.d;
    return html`<tr data-row="${r.id}">
    <td class="nowrap hide-sm"><span class="hist-type t-${r.type}">${icon(TYPE_ICON[r.type])}${TYPE_LABEL2[r.type]}</span></td>
    <td class="nowrap"><a href="#/${TYPE_ROUTE2[r.type]}/${r.id}"><strong>${r.number || "Draft"}</strong></a><div class="small muted show-sm">${TYPE_LABEL2[r.type]} · ${formatDate(r.date)}</div></td>
    <td><div class="wrap">${r.client || html`<span class="muted">No client</span>`}</div><div class="small muted wrap">${d.projectTitle || ""}</div></td>
    <td class="hide-sm nowrap">${formatDate(r.date)}</td>
    <td class="right nowrap num">${formatMoney(r.amount, { currency: r.currency })}${r.paid ? html`<div class="small muted">paid ${formatMoney(r.paid, { currency: r.currency })}</div>` : ""}</td>
    <td>${statusBadge(r.status)}<div class="show-sm"><a class="small" href="#/history/${r.id}">Trail</a></div></td>
    <td class="hide-sm">${relatedCell(r)}</td>
    <td class="right nowrap hide-sm"><a class="btn btn-sm btn-ghost" href="#/history/${r.id}" title="Quotation, invoice, payments and receipts for this job">Trail</a></td>
  </tr>`;
  }
  function groupKey(r, group2) {
    if (group2 === "client") return r.client || "No client";
    if (group2 === "month") return r.date ? r.date.slice(0, 7) : "No date";
    return "";
  }
  function groupLabel(key, group2) {
    if (group2 !== "month" || !/^\d{4}-\d{2}$/.test(key)) return key;
    const [y, m] = key.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleString("en-GB", { month: "long", year: "numeric" });
  }
  function readFilters(query) {
    const f = { ...DEFAULTS };
    for (const k of Object.keys(DEFAULTS)) if (query && query[k] != null) f[k] = String(query[k]);
    if (!SORTS[f.sort]) f.sort = "dateDesc";
    if (!GROUPS[f.group]) f.group = "none";
    return f;
  }
  function filtersToQuery(f) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(f)) if (v !== "" && v !== DEFAULTS[k]) p.set(k, v);
    const s = p.toString();
    return s ? "?" + s : "";
  }
  async function renderList(view, params) {
    const idx = await loadHistory();
    const { rows } = idx;
    let f = readFilters(params.query);
    const clientOpts = [...new Map(rows.filter((r) => r.clientId).map((r) => [r.clientId, r.client])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const currencies = [...new Set(rows.map((r) => r.currency))].sort();
    const activeCount = () => ["type", "status", "client", "from", "to", "min", "max", "currency"].filter((k) => f[k] !== "").length;
    const opt = (value, label, cur) => html`<option value="${value}" ${String(value) === String(cur) ? raw("selected") : ""}>${label}</option>`;
    const statusOptions = () => {
      const list2 = f.type ? STATUS_BY_TYPE[f.type] : [...new Set(Object.values(STATUS_BY_TYPE).flat())];
      return html`${opt("", "Any status", f.status)}${list2.map((s) => opt(s, STATUS_LABEL[s], f.status))}`;
    };
    mount(view, html`
    <div class="page-head">
      <div><h1>Document History</h1><p>Every quotation, invoice and receipt. Search, filter, and follow each job from quotation to receipt.</p></div>
    </div>
    <div class="status-chips" id="h-types" role="tablist" aria-label="Document type"></div>
    <section class="card">
      <form class="hist-filters" id="h-form" autocomplete="off" onsubmit="return false">
        <div class="hist-search">${searchBox({ placeholder: "Search number, client, project, service or transaction ID", value: f.q })}</div>
        <details class="hist-more" ${activeCount() || window.innerWidth > 640 ? raw("open") : ""}>
        <summary>Filters and sorting<span class="hist-active" data-active></span></summary>
        <div class="hist-grid">
        <label class="field"><span class="field-label">Status</span><select class="input" name="status">${statusOptions()}</select></label>
        <label class="field"><span class="field-label">Client</span><select class="input" name="client">${opt("", "All clients", f.client)}${clientOpts.map(([id, name]) => opt(id, name, f.client))}</select></label>
        <label class="field"><span class="field-label">From</span><input class="input" type="date" name="from" value="${f.from}"></label>
        <label class="field"><span class="field-label">To</span><input class="input" type="date" name="to" value="${f.to}"></label>
        <label class="field"><span class="field-label">Amount from</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" name="min" value="${f.min}" placeholder="0"></label>
        <label class="field"><span class="field-label">Amount up to</span><input class="input" type="number" min="0" step="0.01" inputmode="decimal" name="max" value="${f.max}" placeholder="Any"></label>
        ${currencies.length > 1 ? html`<label class="field"><span class="field-label">Currency</span><select class="input" name="currency">${opt("", "Any", f.currency)}${currencies.map((c) => opt(c, c, f.currency))}</select></label>` : ""}
        <label class="field"><span class="field-label">Sort by</span><select class="input" name="sort">${Object.entries(SORTS).map(([k, l]) => opt(k, l, f.sort))}</select></label>
        <label class="field"><span class="field-label">Group by</span><select class="input" name="group">${Object.entries(GROUPS).map(([k, l]) => opt(k, l, f.group))}</select></label>
        <div class="hist-reset"><button type="button" class="btn btn-ghost btn-sm" data-act="clear">Clear filters</button></div>
        </div></details>
      </form>
      <div class="hist-summary small muted" id="h-summary" role="status" aria-live="polite"></div>
      <div id="h-list"></div>
    </section>`);
    const form = view.querySelector("#h-form");
    const listEl = view.querySelector("#h-list");
    const summaryEl = view.querySelector("#h-summary");
    const drawTypes = () => {
      const count2 = (t2) => rows.filter((r) => !t2 || r.type === t2).length;
      view.querySelector("#h-types").innerHTML = [["", "All"], ["quotation", "Quotations"], ["invoice", "Invoices"], ["receipt", "Receipts"]].map(([v, l]) => `<button type="button" role="tab" class="chip ${v === f.type ? "active" : ""}" aria-selected="${v === f.type}" data-type="${v}">${l} (${count2(v)})</button>`).join("");
    };
    const draw = () => {
      replacePath("/history" + filtersToQuery(f));
      drawTypes();
      const n = activeCount();
      view.querySelector("[data-active]").textContent = n ? ` \xB7 ${n} active` : "";
      if (!rows.length) {
        summaryEl.textContent = "";
        mount(listEl, emptyState({ iconName: "history", title: "No documents yet", text: "Quotations, invoices and receipts appear here as soon as you create them.", action: html`<a class="btn btn-primary" href="#/quotations/new">${icon("plus")} New quotation</a>` }));
        return;
      }
      if (f.min !== "" && f.max !== "" && Number(f.min) > Number(f.max)) {
        summaryEl.textContent = "";
        mount(listEl, html`<div class="card-body"><div class="alert alert-warning">“Amount from” is larger than “Amount up to”, so nothing can match.</div></div>`);
        return;
      }
      if (f.from && f.to && f.from > f.to) {
        summaryEl.textContent = "";
        mount(listEl, html`<div class="card-body"><div class="alert alert-warning">The “From” date is after the “To” date, so nothing can match.</div></div>`);
        return;
      }
      const hits = filterRows(rows, f);
      summaryEl.textContent = `${hits.length} of ${rows.length} document${rows.length === 1 ? "" : "s"}` + (hits.length ? ` \xB7 total ${moneyList(totalsByCurrency(hits))} (cancelled and void not counted)` : "");
      if (!hits.length) {
        mount(listEl, html`<div class="card-body muted">No documents match these filters. <button type="button" class="btn btn-ghost btn-sm" data-act="clear">Clear filters</button></div>`);
        return;
      }
      const head = html`<thead><tr><th class="hide-sm">Type</th><th>Number</th><th>Client &amp; project</th><th class="hide-sm">Date</th><th class="right">Amount</th><th>Status</th><th class="hide-sm">Related</th><th class="hide-sm"></th></tr></thead>`;
      let body;
      if (f.group === "none") body = html`<tbody>${hits.map(rowHtml)}</tbody>`;
      else {
        const groups = /* @__PURE__ */ new Map();
        hits.forEach((r) => {
          const k = groupKey(r, f.group);
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push(r);
        });
        body = html`${[...groups.entries()].map(([k, list2]) => html`<tbody class="hist-group">
        <tr class="hist-group-head"><th colspan="8"><span>${groupLabel(k, f.group)}</span><span class="small muted">${list2.length} document${list2.length === 1 ? "" : "s"} · ${moneyList(totalsByCurrency(list2))}</span></th></tr>
        ${list2.map(rowHtml)}</tbody>`)}`;
      }
      mount(listEl, html`<div class="table-wrap"><table class="table hist-table">${head}${body}</table></div>`);
    };
    draw();
    const readForm = () => {
      const d = new FormData(form);
      for (const k of ["status", "client", "from", "to", "min", "max", "currency", "sort", "group"]) f[k] = d.has(k) ? String(d.get(k) || "") : f[k];
      f.q = String(d.get("q") || "");
    };
    on(view, "input", "input[name=q]", debounce(() => {
      readForm();
      draw();
    }, 200));
    form.addEventListener("change", () => {
      readForm();
      draw();
    });
    form.addEventListener("input", debounce((e) => {
      if (e.target.name === "min" || e.target.name === "max") {
        readForm();
        draw();
      }
    }, 300));
    on(view, "click", "[data-type]", (e, el2) => {
      f.type = el2.dataset.type;
      if (f.status && f.type && !STATUS_BY_TYPE[f.type].includes(f.status)) f.status = "";
      form.querySelector("[name=status]").innerHTML = "";
      mount(form.querySelector("[name=status]"), statusOptions());
      draw();
    });
    on(view, "click", "[data-act=clear]", () => {
      f = { ...DEFAULTS };
      form.reset();
      form.querySelectorAll("input").forEach((i) => {
        i.value = "";
      });
      form.querySelector("[name=sort]").value = "dateDesc";
      form.querySelector("[name=group]").value = "none";
      form.querySelectorAll("select[name=status],select[name=client],select[name=currency]").forEach((s) => {
        s.value = "";
      });
      mount(form.querySelector("[name=status]"), statusOptions());
      draw();
    });
  }
  function trailFor(id, idx) {
    const start = idx.byId.get(id);
    if (!start) return null;
    let quotation = null;
    let invoices = [];
    if (start.type === "quotation") quotation = start;
    else {
      const inv = start.type === "invoice" ? start : idx.byId.get(start.invoiceId);
      if (inv && inv.quotationId) quotation = idx.byId.get(inv.quotationId) || null;
      if (!quotation && inv) invoices = [inv];
    }
    if (quotation) invoices = idx.invoicesByQuotation.get(quotation.id) || [];
    if (start.type === "invoice" && !invoices.includes(start)) invoices = [...invoices, start];
    const rowOf = new Map(idx.rows.map((r) => [r.id, r]));
    return {
      start,
      quotation: quotation ? rowOf.get(quotation.id) : null,
      invoices: invoices.map((inv) => ({
        row: rowOf.get(inv.id),
        payments: (idx.payByInvoice.get(inv.id) || []).slice().sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.id || "").localeCompare(b.id || "")),
        receipts: idx.receiptsByInvoice.get(inv.id) || []
      }))
    };
  }
  function eventsOf(d) {
    const ev = [{ at: d.createdAt, text: "Created" }];
    const logged = /* @__PURE__ */ new Set();
    (d.history || []).forEach((h) => {
      logged.add(h.action);
      ev.push({ at: h.at, text: `${h.action[0].toUpperCase()}${h.action.slice(1)}${h.note && !/^PAY-/.test(h.note) ? ` (${h.note})` : ""}` });
    });
    const FIELDS = { sentAt: ["sent", "Sent"], approvedAt: ["approved", "Approved"], rejectedAt: ["rejected", "Rejected"], issuedAt: ["issued", "Issued"], cancelledAt: ["cancelled", "Cancelled"], voidedAt: ["void", "Void"] };
    for (const [field, [action, text]] of Object.entries(FIELDS)) if (d[field] && !logged.has(action)) ev.push({ at: d[field], text: text + (field === "voidedAt" && d.voidReason ? ` (${d.voidReason})` : "") });
    return ev.filter((e) => e.at).sort((a, b) => a.at.localeCompare(b.at));
  }
  var when = (iso) => iso ? new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  function docCard(r, current2) {
    const d = r.d;
    return html`<div class="trail-doc ${r.id === current2 ? "current" : ""}">
    <div class="trail-doc-head">
      <span class="hist-type t-${r.type}">${icon(TYPE_ICON[r.type])}${TYPE_LABEL2[r.type]}</span>
      <a href="#/${TYPE_ROUTE2[r.type]}/${r.id}"><strong>${r.number || "Draft"}</strong></a>
      ${statusBadge(r.status)}
      ${r.id === current2 ? html`<span class="small muted">(you came from here)</span>` : ""}
    </div>
    <div class="trail-doc-meta">
      <span>${formatDate(r.date)}</span><span class="num">${formatMoney(r.amount, { currency: r.currency })}</span>
      ${d.language ? html`<span>${d.language === "bn" ? "\u09AC\u09BE\u0982\u09B2\u09BE" : "English"}</span>` : ""}
    </div>
    <ul class="trail-events">${eventsOf(d).map((e) => html`<li><span class="when">${when(e.at)}</span> ${e.text}</li>`)}</ul>
  </div>`;
  }
  async function renderTrail(view, params) {
    const idx = await loadHistory();
    const t2 = trailFor(params.id, idx);
    if (!t2) {
      mount(view, html`<div class="alert alert-error">This document was not found. <a href="#/history">Back to Document History</a></div>`);
      return;
    }
    const first = t2.quotation || t2.invoices[0]?.row || idx.rows.find((r) => r.id === t2.start.id);
    const receiptById = new Map(t2.invoices.flatMap((i) => i.receipts.map((r) => [r.id, r])));
    const rowOf = new Map(idx.rows.map((r) => [r.id, r]));
    mount(view, html`
    <div class="page-head">
      <div><a class="small back-link" href="#/history">${icon("chevronLeft")} Document History</a>
        <h1>Document trail</h1>
        <p>${first.client || "No client"}${first.d.projectTitle ? html` · ${first.d.projectTitle}` : ""}</p></div>
    </div>
    <div class="trail">
      ${t2.quotation ? html`<section class="trail-step"><div class="trail-step-label">1 · Quotation</div>${docCard(t2.quotation, t2.start.id)}</section>` : html`<section class="trail-step"><div class="trail-step-label">1 · Quotation</div><div class="trail-none muted small">No quotation: this invoice was created directly.</div></section>`}
      ${t2.invoices.length ? t2.invoices.map((inv, n) => html`
        <section class="trail-step">
          <div class="trail-step-label">${t2.invoices.length > 1 ? `2.${n + 1}` : "2"} · Invoice</div>
          ${docCard(inv.row, t2.start.id)}
          <div class="trail-step-label">3 · Payments and receipts</div>
          ${inv.payments.length ? html`<div class="table-wrap"><table class="table trail-pay">
            <thead><tr><th>Payment</th><th>Date</th><th class="hide-sm">Method</th><th class="right">Amount</th><th>Receipt</th></tr></thead>
            <tbody>${inv.payments.map((p) => {
      const rc = p.receiptId ? receiptById.get(p.receiptId) : null;
      const rr = rc ? rowOf.get(rc.id) : null;
      return html`<tr class="${p.reversed ? "reversed" : ""}">
                <td class="nowrap"><strong>${p.id}</strong>${p.reversed ? html`<div class="small" style="color:var(--c-error)">Reversed${p.reversedReason ? `: ${p.reversedReason}` : ""}</div>` : ""}</td>
                <td class="nowrap">${formatDate(p.date)}</td>
                <td class="hide-sm">${p.methodLabel || ""}${p.transactionId ? html`<div class="small muted">${p.transactionId}</div>` : ""}</td>
                <td class="right num nowrap">${formatMoney(p.amount, { currency: p.currency || inv.row.currency })}</td>
                <td class="nowrap">${rc ? html`${docLink(rc)} ${statusBadge(rr.status)}${rc.id === t2.start.id ? html` <span class="small muted">(you came from here)</span>` : ""}` : html`<span class="muted small">Not created</span>`}</td>
              </tr>`;
    })}</tbody></table></div>
            <div class="small muted trail-balance">Paid ${formatMoney(inv.row.paid || 0, { currency: inv.row.currency })} of ${formatMoney(inv.row.amount, { currency: inv.row.currency })} · outstanding ${formatMoney(Math.max(inv.row.amount - (inv.row.paid || 0), 0), { currency: inv.row.currency })}</div>` : html`<div class="trail-none muted small">No payments recorded yet.${inv.row.status !== "draft" && inv.row.status !== "cancelled" ? html` <a href="#/payments/new?invoice=${inv.row.id}">Record a payment</a>` : ""}</div>`}
        </section>`) : html`<section class="trail-step"><div class="trail-step-label">2 · Invoice</div><div class="trail-none muted small">Not invoiced yet.${t2.quotation && t2.quotation.status === "approved" ? html` <a href="#/quotations/${t2.quotation.id}">Open the quotation to convert it</a>` : ""}</div></section>`}
    </div>`);
  }
  async function render10(view, params) {
    if (params.id) return renderTrail(view, params);
    return renderList(view, params);
  }

  // js/clients-data.js
  var EMPTY_CLIENT = {
    name: "",
    contactPerson: "",
    designation: "",
    email: "",
    phone: "",
    whatsapp: "",
    address: "",
    country: "Bangladesh",
    preferredLanguage: "en",
    notes: ""
  };
  async function listClients({ includeArchived = false } = {}) {
    const all = await getAll("clients");
    return all.filter((c) => includeArchived || !c.archived).sort((a, b) => a.name.localeCompare(b.name));
  }
  var getClient = (id) => get("clients", id);
  var norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9ঀ-৿@]+/g, "");
  async function findDuplicates(c, exceptId = null) {
    const all = await getAll("clients");
    const name = norm(c.name);
    const email = norm(c.email);
    const phone = String(c.phone || "").replace(/\D/g, "").slice(-10);
    return all.filter((x) => x.id !== exceptId && (name && norm(x.name) === name || email && norm(x.email) === email || phone.length >= 8 && String(x.phone || "").replace(/\D/g, "").slice(-10) === phone));
  }
  async function saveClient(data) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const isNew = !data.id;
    const rec = {
      ...EMPTY_CLIENT,
      ...data,
      id: data.id || await nextId("CL"),
      name: String(data.name || "").trim(),
      nameLower: String(data.name || "").trim().toLowerCase(),
      archived: !!data.archived,
      createdAt: data.createdAt || now,
      updatedAt: now
    };
    await put("clients", rec);
    await logAudit(isNew ? "client.create" : "client.update", { label: `Client ${rec.name} ${isNew ? "added" : "updated"}`, ref: rec.id });
    return rec;
  }
  async function setClientArchived(id, archived) {
    const c = await getClient(id);
    if (!c) return null;
    c.archived = archived;
    c.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await put("clients", c);
    await logAudit("client.archive", { label: `Client ${c.name} ${archived ? "archived" : "restored"}`, ref: id });
    return c;
  }
  function clientSnapshot(c) {
    if (!c) return null;
    return {
      name: c.name,
      contactPerson: c.contactPerson,
      designation: c.designation,
      email: c.email,
      phone: c.phone,
      whatsapp: c.whatsapp,
      address: c.address,
      country: c.country
    };
  }

  // js/modules/clients.js
  var SCHEMA = {
    name: [rules.required("Client / company name")],
    email: [rules.email()],
    phone: [rules.phone()],
    whatsapp: [rules.phone()]
  };
  async function openClientForm(existing = null, prefill = {}) {
    const c = { ...EMPTY_CLIENT, ...existing || {}, ...prefill };
    let result = null;
    await modal({
      title: existing ? `Edit ${existing.name}` : "Add client",
      size: "lg",
      body: html`<form id="client-form" novalidate><div class="form-grid">
      ${textField({ name: "name", label: "Client / company name", value: c.name, required: true, cls: "span-2" })}
      ${textField({ name: "contactPerson", label: "Contact person", value: c.contactPerson })}
      ${textField({ name: "designation", label: "Designation", value: c.designation })}
      ${textField({ name: "email", label: "Email", type: "email", value: c.email })}
      ${textField({ name: "phone", label: "Phone", type: "tel", value: c.phone })}
      ${textField({ name: "whatsapp", label: "WhatsApp", type: "tel", value: c.whatsapp })}
      ${textField({ name: "country", label: "Country", value: c.country })}
      ${textArea({ name: "address", label: "Address", value: c.address, rows: 2, cls: "span-2" })}
      ${segmented({ name: "preferredLanguage", label: "Preferred document language", value: c.preferredLanguage, options: { en: "English", bn: "\u09AC\u09BE\u0982\u09B2\u09BE" } })}
      ${textArea({ name: "notes", label: "Notes (private, not printed)", value: c.notes, rows: 2, cls: "span-2" })}
    </div></form>`,
      actions: [{ label: "Cancel", value: null }, { label: existing ? "Save changes" : "Add client", value: "save", kind: "primary" }],
      onAction: async (v, m) => {
        if (v !== "save") return true;
        const form = m.querySelector("#client-form");
        if (!validateForm(form, SCHEMA)) return false;
        const data = Object.fromEntries(Object.entries(formData(form)).map(([k, val]) => [k, String(val).trim()]));
        const dupes = await findDuplicates(data, existing?.id);
        if (dupes.length) {
          const d = dupes[0];
          const choice = await modal({
            title: "This client may already exist",
            body: html`<p><strong>${d.name}</strong> (${d.id})${d.archived ? " \u2014 archived" : ""} has the same ${[
              d.name.toLowerCase() === data.name.toLowerCase() && "name",
              data.email && d.email && d.email.toLowerCase() === data.email.toLowerCase() && "email",
              data.phone && String(d.phone).replace(/\D/g, "").slice(-10) === data.phone.replace(/\D/g, "").slice(-10) && "phone number"
            ].filter(Boolean).join(" and ") || "details"}.</p><p class="muted">Using the existing client avoids duplicates in your database.</p>`,
            actions: [{ label: "Save anyway", value: "save" }, ...existing ? [] : [{ label: `Use ${d.name}`, value: "use", kind: "primary" }]]
          });
          if (!choice) return false;
          if (choice === "use") {
            if (d.archived) await setClientArchived(d.id, false);
            result = await getClient(d.id);
            return true;
          }
        }
        result = await saveClient({ ...existing || {}, ...data });
        toast(existing ? "Client saved." : `${result.name} added (${result.id}).`);
        return true;
      }
    });
    return result;
  }
  function clientDocsSummary(docs, payments) {
    const pmap = /* @__PURE__ */ new Map();
    payments.forEach((p) => {
      if (!pmap.has(p.invoiceId)) pmap.set(p.invoiceId, []);
      pmap.get(p.invoiceId).push(p);
    });
    return docs.map((d) => {
      const st = d.type === "quotation" ? quotationStatus(d) : d.type === "invoice" ? invoiceSummary(d, pmap.get(d.id) || []).status : d.status || "issued";
      return { d, st, total: d.type === "receipt" ? d.amount : documentTotals(d).total };
    });
  }
  async function renderList2(view, params) {
    let showArchived = false;
    let q = "";
    mount(view, html`
    <div class="page-head">
      <div><h1>Clients</h1><p>Your client database. Select a client in any document to fill in their details.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="add">${icon("plus")} Add client</button></div>
    </div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:420px">${searchBox({ placeholder: "Search by name, contact, email, phone or ID" })}</div>
        <label class="check"><input type="checkbox" data-act="archived"><span>Show archived</span></label>
      </div>
      <div id="client-list"></div>
    </section>`);
    const listEl = view.querySelector("#client-list");
    const draw = async () => {
      const all = await listClients({ includeArchived: showArchived });
      const s = q.trim().toLowerCase();
      const rows = !s ? all : all.filter((c) => [c.id, c.name, c.contactPerson, c.email, c.phone, c.whatsapp, c.address].join(" ").toLowerCase().includes(s));
      if (!all.length && !s) {
        mount(listEl, emptyState({ iconName: "clients", title: "No clients yet", text: "Add your first client. You can also add clients while creating a quotation.", action: html`<button type="button" class="btn btn-primary" data-act="add">${icon("plus")} Add client</button>` }));
        return;
      }
      mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Client</th><th>Contact</th><th class="hide-sm">Phone / Email</th><th class="hide-sm">Language</th><th></th></tr></thead>
      <tbody>${rows.map((c) => html`<tr>
        <td><a href="#/clients/${c.id}"><strong>${c.name}</strong></a><div class="small muted">${c.id}${c.archived ? " \xB7 archived" : ""}</div></td>
        <td>${c.contactPerson || "\u2014"}<div class="small muted">${c.designation || ""}</div></td>
        <td class="hide-sm">${c.phone || ""}<div class="small muted">${c.email || ""}</div></td>
        <td class="hide-sm">${c.preferredLanguage === "bn" ? "\u09AC\u09BE\u0982\u09B2\u09BE" : "English"}</td>
        <td class="right nowrap">
          <a class="btn btn-sm btn-ghost" href="#/quotations/new?client=${c.id}" title="New quotation for ${c.name}">${icon("quotation")}<span class="hide-sm">Quote</span></a>
          <button type="button" class="btn btn-sm" data-act="edit" data-id="${c.id}">${icon("edit")}<span class="hide-sm">Edit</span></button>
        </td></tr>`)}</tbody></table></div>` : html`<div class="mini-empty">No clients match “${q}”.</div>`);
    };
    await draw();
    view.querySelector("input[type=search]").addEventListener("input", debounce((e) => {
      q = e.target.value;
      draw();
    }, 150));
    view.querySelector("[data-act=archived]").addEventListener("change", (e) => {
      showArchived = e.target.checked;
      draw();
    });
    on(view, "click", "[data-act=add]", async () => {
      const c = await openClientForm();
      if (c) draw();
    });
    on(view, "click", "[data-act=edit]", async (e, b) => {
      const c = await openClientForm(await getClient(b.dataset.id));
      if (c) draw();
    });
    if (params.id === "new") {
      const c = await openClientForm();
      history.replaceState(null, "", "#/clients");
      if (c) draw();
    }
  }
  async function renderDetail(view, id) {
    const c = await getClient(id);
    if (!c) {
      mount(view, emptyState({ iconName: "clients", title: "Client not found", text: `There is no client with ID ${id}.`, action: html`<a class="btn" href="#/clients">Back to clients</a>` }));
      return;
    }
    const [docs, payments] = await Promise.all([getAll("documents"), getAll("payments")]);
    const mine = clientDocsSummary(docs.filter((d) => d.clientId === id && !d.archived), payments.filter((p) => p.clientId === id)).sort((a, b) => (b.d.issueDate || "").localeCompare(a.d.issueDate || ""));
    const route = { quotation: "quotations", invoice: "invoices", receipt: "payments" };
    const row = (label, value) => value ? html`<div><div class="small muted">${label}</div><div style="white-space:pre-line">${value}</div></div>` : "";
    mount(view, html`
    <div class="page-head">
      <div><a href="#/clients" class="small">← Clients</a><h1 style="margin-top:6px">${c.name}</h1><p>${c.id}${c.archived ? " \xB7 Archived" : ""}</p></div>
      <div class="page-actions">
        <a class="btn btn-primary" href="#/quotations/new?client=${c.id}">${icon("plus")} New quotation</a>
        <button type="button" class="btn" data-act="edit">${icon("edit")} Edit</button>
        <button type="button" class="btn ${c.archived ? "" : "btn-danger"}" data-act="archive">${c.archived ? "Restore client" : "Archive"}</button>
      </div>
    </div>
    <div class="grid-2">
      <section class="card"><div class="card-head"><h2>Details</h2></div>
        <div class="card-body grid-2" style="gap:16px">
          ${row("Contact person", c.contactPerson)}${row("Designation", c.designation)}
          ${row("Email", c.email)}${row("Phone", c.phone)}${row("WhatsApp", c.whatsapp)}${row("Country", c.country)}
          ${row("Address", c.address)}${row("Preferred language", c.preferredLanguage === "bn" ? "\u09AC\u09BE\u0982\u09B2\u09BE" : "English")}
          ${row("Notes", c.notes)}
        </div></section>
      <section class="card"><div class="card-head"><h2>Documents</h2><span class="muted small">${mine.length}</span></div>
        ${mine.length ? html`<div class="table-wrap"><table class="table"><tbody>${mine.map(({ d, st, total }) => html`<tr>
            <td class="nowrap"><a href="#/${route[d.type]}/${d.id}"><strong>${d.number}</strong></a><div class="small muted">${d.projectTitle || ""}</div></td>
            <td class="nowrap hide-sm">${formatDate(d.issueDate)}</td>
            <td class="right num nowrap">${formatMoney(total, { currency: d.currency })}</td>
            <td>${badge(STATUS_LABEL[st] || st, STATUS_TONE[st])}</td></tr>`)}</tbody></table></div>` : html`<div class="mini-empty">No documents for this client yet.</div>`}
      </section>
    </div>`);
    view.querySelector("[data-act=edit]").addEventListener("click", async () => {
      if (await openClientForm(c)) renderDetail(view, id);
    });
    view.querySelector("[data-act=archive]").addEventListener("click", async () => {
      if (!c.archived) {
        const ok = await confirmDialog({ title: `Archive ${c.name}?`, message: "Archived clients are hidden from lists and pickers. Their documents are kept, and you can restore the client at any time.", confirmLabel: "Archive" });
        if (!ok) return;
      }
      await setClientArchived(id, !c.archived);
      toast(c.archived ? "Client restored." : "Client archived.");
      renderDetail(view, id);
    });
  }
  async function render11(view, params) {
    if (params.id && params.id !== "new") return renderDetail(view, params.id);
    return renderList2(view, params);
  }

  // js/services-data.js
  var UNITS = ["Video", "Project", "Design", "Post", "Hour", "Day", "Month", "Minute", "Item", "Package"];
  async function listServices({ includeArchived = false } = {}) {
    const all = await getAll("services");
    return all.filter((s) => includeArchived || !s.archived).sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  }
  var getService = (id) => get("services", id);
  async function saveService(data) {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const isNew = !data.id;
    const rec = {
      nameEn: "",
      nameBn: "",
      description: "",
      category: "",
      rate: 0,
      unit: "Project",
      currency: "BDT",
      notes: "",
      ...data,
      id: data.id || await nextId("SV"),
      archived: !!data.archived,
      createdAt: data.createdAt || now,
      updatedAt: now
    };
    await put("services", rec);
    await logAudit(isNew ? "service.create" : "service.update", { label: `Service ${rec.nameEn || rec.nameBn} ${isNew ? "added" : "updated"}`, ref: rec.id });
    return rec;
  }
  async function setServiceArchived(id, archived) {
    const s = await getService(id);
    if (!s) return null;
    s.archived = archived;
    s.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await put("services", s);
    await logAudit("service.archive", { label: `Service ${s.nameEn} ${archived ? "archived" : "restored"}`, ref: id });
    return s;
  }
  async function deleteService(id) {
    const docs = await getAll("documents");
    const used = docs.filter((d) => (d.items || []).some((i) => i.serviceId === id));
    if (used.length) return { ok: false, usedIn: used.map((d) => d.number).filter(Boolean) };
    const s = await getService(id);
    await remove("services", id);
    await logAudit("service.delete", { label: `Service ${s ? s.nameEn : id} deleted`, ref: id });
    return { ok: true };
  }
  function serviceName(s, lang) {
    return lang === "bn" ? s.nameBn || s.nameEn : s.nameEn || s.nameBn;
  }

  // js/modules/services.js
  var SCHEMA2 = {
    rate: [rules.range(0, 1e8, "Default price")]
  };
  async function openServiceForm(existing = null) {
    const prefs = await getPreferences();
    const s = existing || { nameEn: "", nameBn: "", description: "", category: "", rate: 0, unit: "Project", currency: prefs.defaultCurrency, notes: "" };
    const categories = [...new Set((await listServices({ includeArchived: true })).map((x) => x.category).filter(Boolean))];
    let result = null;
    await modal({
      title: existing ? `Edit ${existing.nameEn || existing.nameBn}` : "Add service",
      size: "lg",
      body: html`<form id="svc-form" novalidate><div class="form-grid">
      ${textField({ name: "nameEn", label: "Service name (English)", value: s.nameEn })}
      ${textField({ name: "nameBn", label: "Service name (\u09AC\u09BE\u0982\u09B2\u09BE)", value: s.nameBn, lang: "bn" })}
      ${textArea({ name: "description", label: "Default description", value: s.description, rows: 3, cls: "span-2", hint: "Copied into a document line when you pick this service. You can still change it per document." })}
      ${textField({ name: "category", label: "Category", value: s.category, attrs: 'list="svc-categories"' })}
      <datalist id="svc-categories">${categories.map((c) => html`<option value="${c}">`)}</datalist>
      ${selectField({ name: "unit", label: "Unit", value: s.unit, options: [.../* @__PURE__ */ new Set([...UNITS, s.unit])].map((u) => ({ value: u, label: u })) })}
      ${numberField({ name: "rate", label: "Default price", value: fromMinor(s.rate), min: 0, step: "0.01" })}
      ${selectField({ name: "currency", label: "Currency", value: s.currency, options: Object.keys(CURRENCIES).map((k) => ({ value: k, label: `${k} (${CURRENCIES[k].symbol})` })) })}
      ${textArea({ name: "notes", label: "Notes (private)", value: s.notes, rows: 2, cls: "span-2" })}
    </div></form>`,
      actions: [{ label: "Cancel", value: null }, { label: existing ? "Save changes" : "Add service", value: "save", kind: "primary" }],
      onAction: async (v, m) => {
        if (v !== "save") return true;
        const form = m.querySelector("#svc-form");
        const d = formData(form);
        if (!d.nameEn.trim() && !d.nameBn.trim()) {
          validateForm(form, { nameEn: [() => "Enter an English or Bangla name."] });
          return false;
        }
        if (!validateForm(form, SCHEMA2)) return false;
        result = await saveService({ ...existing || {}, ...Object.fromEntries(Object.entries(d).map(([k, x]) => [k, String(x).trim()])), rate: toMinor(d.rate) });
        toast(existing ? "Service saved." : `Service added (${result.id}).`);
        return true;
      }
    });
    return result;
  }
  async function render12(view, params) {
    let q = "";
    let showArchived = false;
    let category = "";
    mount(view, html`
    <div class="page-head">
      <div><h1>Services</h1><p>Your service and pricing library. Pick a service in a quotation to fill its name, description, unit and price.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="add">${icon("plus")} Add service</button></div>
    </div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 260px;max-width:380px">${searchBox({ placeholder: "Search services in English or \u09AC\u09BE\u0982\u09B2\u09BE" })}</div>
        <select class="input" style="width:auto;min-width:180px" data-act="category" aria-label="Category"><option value="">All categories</option></select>
        <label class="check"><input type="checkbox" data-act="archived"><span>Show archived</span></label>
      </div>
      <div id="svc-list"></div>
    </section>`);
    const listEl = view.querySelector("#svc-list");
    const catSel = view.querySelector("[data-act=category]");
    const draw = async () => {
      const all = await listServices({ includeArchived: showArchived });
      const cats = [...new Set(all.map((s2) => s2.category).filter(Boolean))].sort();
      catSel.innerHTML = '<option value="">All categories</option>' + cats.map((c) => `<option ${c === category ? "selected" : ""}>${c.replace(/</g, "&lt;")}</option>`).join("");
      const s = q.trim().toLowerCase();
      const rows = all.filter((x) => (!category || x.category === category) && (!s || [x.id, x.nameEn, x.nameBn, x.category, x.description].join(" ").toLowerCase().includes(s)));
      if (!all.length && !s) {
        mount(listEl, emptyState({ iconName: "services", title: "No services yet", text: "Add the services you offer, with Bangla and English names and a default price.", action: html`<button type="button" class="btn btn-primary" data-act="add">${icon("plus")} Add service</button>` }));
        return;
      }
      mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table">
      <thead><tr><th>Service</th><th class="hide-sm">Category</th><th class="right">Default price</th><th class="hide-sm">Unit</th><th></th></tr></thead>
      <tbody>${rows.map((x) => html`<tr>
        <td><strong>${x.nameEn || x.nameBn}</strong>${x.archived ? html` ${badge("Archived")}` : ""}<div class="small muted bn">${x.nameEn ? x.nameBn : ""}</div>${x.description ? html`<div class="small muted">${x.description.slice(0, 90)}${x.description.length > 90 ? "\u2026" : ""}</div>` : ""}</td>
        <td class="hide-sm">${x.category || "\u2014"}</td>
        <td class="right num nowrap">${x.rate ? formatMoney(x.rate, { currency: x.currency }) : html`<span class="muted">Not set</span>`}</td>
        <td class="hide-sm">${x.unit}</td>
        <td class="right nowrap">
          <button type="button" class="btn btn-sm" data-act="edit" data-id="${x.id}">${icon("edit")}<span class="hide-sm">Edit</span></button>
          <button type="button" class="btn btn-sm btn-ghost" data-act="${x.archived ? "restore" : "archive"}" data-id="${x.id}">${x.archived ? "Restore" : "Archive"}</button>
          <button type="button" class="btn btn-sm btn-danger btn-icon" data-act="delete" data-id="${x.id}" aria-label="Delete ${x.nameEn}">${icon("trash")}</button>
        </td></tr>`)}</tbody></table></div>` : html`<div class="mini-empty">No services match.</div>`);
    };
    await draw();
    view.querySelector("input[type=search]").addEventListener("input", debounce((e) => {
      q = e.target.value;
      draw();
    }, 150));
    view.querySelector("[data-act=archived]").addEventListener("change", (e) => {
      showArchived = e.target.checked;
      draw();
    });
    catSel.addEventListener("change", () => {
      category = catSel.value;
      draw();
    });
    on(view, "click", "[data-act=add]", async () => {
      if (await openServiceForm()) draw();
    });
    on(view, "click", "[data-act=edit]", async (e, b) => {
      if (await openServiceForm(await getService(b.dataset.id))) draw();
    });
    on(view, "click", "[data-act=archive],[data-act=restore]", async (e, b) => {
      await setServiceArchived(b.dataset.id, b.dataset.act === "archive");
      toast(b.dataset.act === "archive" ? "Service archived. It no longer appears in pickers." : "Service restored.");
      draw();
    });
    on(view, "click", "[data-act=delete]", async (e, b) => {
      const sv = await getService(b.dataset.id);
      const ok = await confirmDialog({ title: `Delete ${sv.nameEn || sv.nameBn}?`, message: "The service is removed from your library. Documents keep their own copy of the service lines.", confirmLabel: "Delete", danger: true });
      if (!ok) return;
      const r = await deleteService(sv.id);
      if (!r.ok) {
        const arch = await confirmDialog({ title: "This service is used in documents", message: `It appears in ${r.usedIn.slice(0, 5).join(", ")}${r.usedIn.length > 5 ? "\u2026" : ""}. Archive it instead, so it is hidden from pickers but history stays complete?`, confirmLabel: "Archive instead" });
        if (arch) {
          await setServiceArchived(sv.id, true);
          toast("Service archived.");
        }
      } else toast("Service deleted.");
      draw();
    });
    if (params.id === "new") {
      const r = await openServiceForm();
      history.replaceState(null, "", "#/services");
      if (r) draw();
    }
  }

  // js/documents-data.js
  var newId = () => "doc_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  var newItemId = () => "it_" + Math.random().toString(36).slice(2, 9);
  function emptyItem() {
    return { id: newItemId(), serviceId: null, name: "", description: "", quantity: 1, unit: "", unitPrice: 0, discount: null };
  }
  var EMPTY_TERMS = { paymentTerms: "", advancePayment: "", deliveryTimeline: "", revisionPolicy: "", terms: "", notes: "" };
  async function lastTerms(lang, exceptId = null) {
    const all = (await getAll("documents")).filter((d) => d.type === "quotation" && d.id !== exceptId && d.language === lang).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return { ...EMPTY_TERMS, ...all[0]?.terms || {} };
  }
  async function newQuotation({ clientId = null } = {}) {
    const prefs = await getPreferences();
    const lang = getLastLanguage(prefs.defaultLanguage);
    const today = todayISO();
    const terms = await lastTerms(lang);
    const methods = (await getPaymentMethods()).filter((m) => m.enabled);
    return {
      id: newId(),
      type: "quotation",
      number: null,
      status: "draft",
      language: lang,
      bnNumerals: prefs.bnNumerals,
      currency: prefs.defaultCurrency,
      issueDate: today,
      validUntil: addDaysISO(today, prefs.quotationValidityDays),
      projectTitle: "",
      clientId,
      client: null,
      project: { overview: "", scope: "", deliverables: "", timeline: "", milestones: "" },
      items: [emptyItem()],
      discount: { type: "percent", value: 0 },
      tax: { enabled: false, rate: 15, label: "" },
      terms,
      paymentMethodIds: methods.length ? [methods[0].id] : [],
      history: [],
      snapshot: null,
      archived: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  var getDocument = (id) => get("documents", id);
  async function listDocuments(type = null) {
    const all = await getAll("documents");
    return all.filter((d) => !type || d.type === type);
  }
  async function saveDocument(doc, { audit = null } = {}) {
    doc.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    for (let attempt = 0; attempt < 5; attempt++) {
      if (!doc.number) doc.number = await takeNextNumber(doc.type);
      try {
        await put("documents", doc);
        if (audit) await logAudit(audit.action, { label: audit.label, ref: doc.id });
        notifyChange("documents", doc.id);
        return doc;
      } catch (e) {
        if (e && e.name === "ConstraintError" && attempt < 4) {
          doc.number = null;
          continue;
        }
        throw e;
      }
    }
    return doc;
  }
  async function liveContext(doc) {
    const [profile, templates, methods, prefs] = await Promise.all([getProfile(), getTemplates(), getPaymentMethods(), getPreferences()]);
    return {
      profile,
      template: templates[doc.type],
      paymentMethods: methods.filter((m) => (doc.paymentMethodIds || []).includes(m.id)),
      prefs: { dateFormat: prefs.dateFormat, bnTitles: prefs.bnTitles }
    };
  }
  async function renderContext(doc) {
    const ctx = doc.snapshot ? { ...doc.snapshot } : await liveContext(doc);
    if (doc.snapshot) ctx.template = completeTemplate(doc.type, ctx.template);
    if (doc.type === "invoice") ctx.payments = (await getAllByIndex("payments", "invoiceId", doc.id)).filter((p) => !p.reversed);
    return ctx;
  }
  async function buildSnapshot(doc) {
    const ctx = await liveContext(doc);
    return {
      ...ctx,
      templateVersion: TEMPLATE_VERSION,
      client: doc.client ? { ...doc.client } : null,
      language: doc.language,
      currency: doc.currency,
      totals: documentTotals(doc),
      frozenAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  function addHistory(doc, action, note = "") {
    doc.history = [...doc.history || [], { at: (/* @__PURE__ */ new Date()).toISOString(), action, from: doc.status, note }];
  }
  async function markQuotationSent(doc) {
    addHistory(doc, "sent");
    doc.status = "sent";
    doc.sentAt = (/* @__PURE__ */ new Date()).toISOString();
    doc.snapshot = await buildSnapshot(doc);
    return saveDocument(doc, { audit: { action: "quotation.sent", label: `Quotation ${doc.number || ""} marked as sent`.replace("  ", " ") } });
  }
  async function setQuotationDecision(doc, decision) {
    if (!["approved", "rejected"].includes(decision)) throw new Error("Unknown decision");
    addHistory(doc, decision);
    if (!doc.snapshot) doc.snapshot = await buildSnapshot(doc);
    doc.status = decision;
    doc[decision + "At"] = (/* @__PURE__ */ new Date()).toISOString();
    return saveDocument(doc, { audit: { action: "quotation." + decision, label: `Quotation ${doc.number} ${decision}` } });
  }
  async function reopenQuotation(doc, reason = "") {
    addHistory(doc, "reopened", reason);
    doc.status = "draft";
    doc.snapshot = null;
    return saveDocument(doc, { audit: { action: "quotation.reopen", label: `Quotation ${doc.number} reopened for editing` } });
  }
  async function duplicateDocument(doc) {
    const prefs = await getPreferences();
    const today = todayISO();
    const copy = JSON.parse(JSON.stringify(doc));
    Object.assign(copy, {
      id: newId(),
      number: null,
      status: "draft",
      snapshot: null,
      history: [],
      archived: false,
      issueDate: today,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
      sentAt: void 0,
      approvedAt: void 0,
      rejectedAt: void 0,
      convertedInvoiceId: void 0,
      convertedInvoiceNumber: void 0,
      issuedAt: void 0,
      cancelledAt: void 0,
      cancelReason: void 0,
      revision: 0,
      duplicatedFrom: doc.number
    });
    if (copy.type === "quotation") copy.validUntil = addDaysISO(today, prefs.quotationValidityDays);
    if (copy.type === "invoice") {
      copy.dueDate = addDaysISO(today, prefs.invoiceDueDays);
      copy.quotationId = null;
      copy.quotationNumber = null;
    }
    copy.items = copy.items.map((i) => ({ ...i, id: newItemId() }));
    return saveDocument(copy, { audit: { action: "document.duplicate", label: `${doc.number} duplicated` } });
  }
  async function convertToInvoice(q) {
    if (q.type !== "quotation") throw new Error("Only quotations can be converted.");
    if (q.status !== "approved") throw new Error("Approve the quotation before converting it.");
    const prefs = await getPreferences();
    const today = todayISO();
    const methods = (await getPaymentMethods()).filter((m) => m.enabled);
    const inv = {
      id: newId(),
      type: "invoice",
      number: await takeNextNumber("invoice"),
      status: "draft",
      language: q.language,
      bnNumerals: q.bnNumerals,
      currency: q.currency,
      issueDate: today,
      dueDate: addDaysISO(today, prefs.invoiceDueDays),
      quotationId: q.id,
      quotationNumber: q.number,
      projectTitle: q.projectTitle,
      clientId: q.clientId,
      client: q.client ? { ...q.client } : null,
      items: JSON.parse(JSON.stringify(q.items)).map((i) => ({ ...i, id: newItemId() })),
      discount: q.discount ? { ...q.discount } : null,
      tax: q.tax ? { ...q.tax } : { enabled: false, rate: 0 },
      terms: { paymentTerms: q.terms?.paymentTerms || "", terms: q.terms?.terms || "", notes: q.terms?.notes || "" },
      paymentMethodIds: q.paymentMethodIds?.length ? [...q.paymentMethodIds] : methods.map((m) => m.id),
      history: [{ at: (/* @__PURE__ */ new Date()).toISOString(), action: "created-from-quotation", note: q.number }],
      snapshot: null,
      archived: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    addHistory(q, "converted", inv.number);
    q.status = "converted";
    q.convertedInvoiceId = inv.id;
    q.convertedInvoiceNumber = inv.number;
    q.convertedAt = (/* @__PURE__ */ new Date()).toISOString();
    q.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await transaction(["documents"], "readwrite", async (tx) => {
      const store = tx.objectStore("documents");
      await req(store.add(inv));
      await req(store.put(q));
    });
    await logAudit("quotation.convert", { label: `Invoice ${inv.number} created from quotation ${q.number}`, ref: inv.id });
    notifyChange("documents", inv.id);
    return inv;
  }
  async function deleteDraft(doc) {
    if (doc.status !== "draft") throw new Error("Only drafts can be deleted.");
    if (doc.issuedAt) throw new Error("This invoice was issued before, so it is kept. Cancel it instead.");
    if (doc.type === "invoice" && (await getAllByIndex("payments", "invoiceId", doc.id)).length) throw new Error("This invoice has payments, so it cannot be deleted.");
    await transaction(["documents"], "readwrite", (tx) => req(tx.objectStore("documents").delete(doc.id)));
    await logAudit("document.delete", { label: `Draft ${doc.number || ""} deleted (number not reused)` });
    notifyChange("documents", doc.id);
  }
  var EMPTY_INV_TERMS = { paymentTerms: "", terms: "", notes: "" };
  async function lastInvoiceTerms(lang) {
    const all = (await getAll("documents")).filter((d) => d.type === "invoice" && d.language === lang).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    const t2 = all[0]?.terms || {};
    return { paymentTerms: t2.paymentTerms || "", terms: t2.terms || "", notes: t2.notes || "" };
  }
  async function newInvoice({ clientId = null } = {}) {
    const prefs = await getPreferences();
    const lang = getLastLanguage(prefs.defaultLanguage);
    const today = todayISO();
    const methods = (await getPaymentMethods()).filter((m) => m.enabled);
    return {
      id: newId(),
      type: "invoice",
      number: null,
      status: "draft",
      revision: 0,
      language: lang,
      bnNumerals: prefs.bnNumerals,
      currency: prefs.defaultCurrency,
      issueDate: today,
      dueDate: addDaysISO(today, prefs.invoiceDueDays),
      quotationId: null,
      quotationNumber: null,
      projectTitle: "",
      clientId,
      client: null,
      project: { overview: "" },
      items: [emptyItem()],
      discount: { type: "percent", value: 0 },
      tax: { enabled: false, rate: 15, label: "" },
      terms: { ...EMPTY_INV_TERMS, ...await lastInvoiceTerms(lang) },
      paymentMethodIds: methods.map((m) => m.id),
      history: [],
      snapshot: null,
      archived: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  async function invoiceIssueProblems(doc) {
    const problems = [];
    if (!doc.client?.name) problems.push("Choose a client.");
    const items = (doc.items || []).filter((i) => i.name?.trim());
    if (!items.length) problems.push("Add at least one service with a name.");
    if (items.some((i) => !i.unitPrice)) problems.push("Every service needs a unit price.");
    const total = documentTotals(doc).total;
    if (total <= 0) problems.push("The total must be more than zero.");
    if (doc.dueDate && doc.issueDate && doc.dueDate < doc.issueDate) problems.push("The due date is before the issue date.");
    const paid = (await getAllByIndex("payments", "invoiceId", doc.id)).filter((p) => !p.reversed).reduce((a, p) => a + p.amount, 0);
    if (paid > total) problems.push("Payments already recorded are more than the new total. Reverse a payment first, or keep the total at least equal to what was paid.");
    return problems;
  }
  async function issueInvoice(doc) {
    const problems = await invoiceIssueProblems(doc);
    if (problems.length) throw new Error(problems.join(" "));
    const again = !!doc.issuedAt;
    addHistory(doc, again ? "reissued" : "issued");
    doc.status = doc.sentAt ? "sent" : "unpaid";
    doc.issuedAt = doc.issuedAt || (/* @__PURE__ */ new Date()).toISOString();
    doc.snapshot = await buildSnapshot(doc);
    return saveDocument(doc, { audit: { action: "invoice.issue", label: `Invoice ${doc.number} ${again ? "re-issued (revision " + (doc.revision || 1) + ")" : "issued"}` } });
  }
  async function markInvoiceSent(doc) {
    if (doc.status === "draft" || doc.status === "cancelled") throw new Error("Issue the invoice first.");
    addHistory(doc, "sent");
    doc.status = "sent";
    doc.sentAt = (/* @__PURE__ */ new Date()).toISOString();
    return saveDocument(doc, { audit: { action: "invoice.sent", label: `Invoice ${doc.number} marked as sent` } });
  }
  async function reviseInvoice(doc, reason) {
    if (!reason || !reason.trim()) throw new Error("Give a reason for the revision.");
    if (doc.status === "draft" || doc.status === "cancelled") throw new Error("Only issued invoices can be revised.");
    addHistory(doc, "revised", reason.trim());
    doc.revision = (doc.revision || 0) + 1;
    doc.status = "draft";
    doc.snapshot = null;
    return saveDocument(doc, { audit: { action: "invoice.revise", label: `Invoice ${doc.number} opened for revision: ${reason.trim()}` } });
  }
  async function cancelInvoice(doc, reason) {
    if (!reason || !reason.trim()) throw new Error("Give a reason for cancelling.");
    const active = (await getAllByIndex("payments", "invoiceId", doc.id)).filter((p) => !p.reversed);
    if (active.length) throw new Error("This invoice has payments. Reverse them first, then cancel the invoice.");
    addHistory(doc, "cancelled", reason.trim());
    if (!doc.snapshot && doc.number) doc.snapshot = await buildSnapshot(doc);
    doc.status = "cancelled";
    doc.cancelledAt = (/* @__PURE__ */ new Date()).toISOString();
    doc.cancelReason = reason.trim();
    return saveDocument(doc, { audit: { action: "invoice.cancel", label: `Invoice ${doc.number} cancelled: ${reason.trim()}` } });
  }

  // js/ui/combobox.js
  function createCombobox(container, opts) {
    const state = { items: opts.items || [], active: 0, filtered: [], value: opts.value ?? null };
    container.classList.add("combo");
    container.innerHTML = `
    <input class="input" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off"
      placeholder="${esc(opts.placeholder || "Search\u2026")}">
    <div class="combo-list" role="listbox"></div>`;
    const input = container.querySelector("input");
    const list2 = container.querySelector(".combo-list");
    const listId = "cb-" + Math.random().toString(36).slice(2, 8);
    list2.id = listId;
    input.setAttribute("aria-controls", listId);
    const current2 = () => state.items.find((i) => String(i.value) === String(state.value));
    const showValue = () => {
      const c = current2();
      input.value = c ? c.label : "";
    };
    function filter(q) {
      const s = q.trim().toLowerCase();
      state.filtered = !s ? state.items.slice(0, 200) : state.items.filter((i) => (i.search || `${i.label} ${i.sub || ""}`).toLowerCase().includes(s)).slice(0, 200);
      state.active = 0;
      renderList5();
    }
    function renderList5() {
      const rows = state.filtered.map((i, idx) => `
      <div class="combo-option ${idx === state.active ? "active" : ""}" role="option" data-idx="${idx}" aria-selected="${idx === state.active}">
        ${esc(i.label)}${i.sub ? `<span class="sub">${esc(i.sub)}</span>` : ""}
      </div>`).join("");
      list2.innerHTML = (rows || '<div class="combo-empty">No matches</div>') + (opts.action ? `<div class="combo-action"><div class="combo-option" data-action role="option">${esc(opts.action.label)}</div></div>` : "");
    }
    function open() {
      container.classList.add("open");
      input.setAttribute("aria-expanded", "true");
      filter("");
    }
    function close() {
      container.classList.remove("open");
      input.setAttribute("aria-expanded", "false");
      showValue();
    }
    function choose(item) {
      state.value = item.value;
      close();
      if (opts.onSelect) opts.onSelect(item);
    }
    input.addEventListener("focus", open);
    input.addEventListener("input", () => {
      container.classList.add("open");
      filter(input.value);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!container.classList.contains("open")) open();
        state.active = Math.min(state.active + 1, state.filtered.length - 1);
        renderList5();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        state.active = Math.max(state.active - 1, 0);
        renderList5();
      } else if (e.key === "Enter") {
        if (container.classList.contains("open") && state.filtered[state.active]) {
          e.preventDefault();
          choose(state.filtered[state.active]);
        }
      } else if (e.key === "Escape") {
        close();
      }
    });
    list2.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const opt = e.target.closest(".combo-option");
      if (!opt) return;
      if (opt.hasAttribute("data-action")) {
        const typed = input.value.trim();
        const cur = current2();
        close();
        opts.action.onClick(cur && cur.label === typed ? "" : typed);
        return;
      }
      choose(state.filtered[Number(opt.dataset.idx)]);
    });
    input.addEventListener("blur", () => setTimeout(close, 120));
    showValue();
    return {
      setItems(items) {
        state.items = items;
        showValue();
      },
      setValue(v) {
        state.value = v;
        showValue();
      },
      getValue() {
        return state.value;
      },
      focus() {
        input.focus();
      }
    };
  }

  // js/ui/line-items.js
  function mountLineItems(container, opts) {
    let items = opts.items.map((i) => ({ ...i }));
    const svcItems = () => opts.services.filter((s) => !s.archived).map((s) => ({
      value: s.id,
      label: serviceName(s, opts.getLang()),
      sub: [opts.getLang() === "bn" ? s.nameEn : s.nameBn, s.rate ? formatMoney(s.rate, { currency: s.currency }) + " / " + s.unit : s.unit].filter(Boolean).join(" \xB7 "),
      search: `${s.nameEn} ${s.nameBn} ${s.category} ${s.id}`
    }));
    const emit = () => opts.onChange(items.map((i) => ({ ...i })));
    function rowHtml2(it, idx) {
      const lt = lineTotals(it);
      const ro = opts.readOnly ? "disabled" : "";
      const dType = it.discount?.type || "percent";
      const dVal = it.discount?.value ? dType === "fixed" ? fromMinor(it.discount.value) : it.discount.value : "";
      return `<div class="li-row" data-idx="${idx}" data-id="${esc(it.id)}">
      <div class="li-head">
        <span class="li-num">${idx + 1}</span>
        <div class="li-picker" data-picker></div>
        <div class="li-tools">
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-li="up" ${idx === 0 || opts.readOnly ? "disabled" : ""} aria-label="Move item ${idx + 1} up" title="Move up (Alt+\u2191)">${icon("chevronUp").value}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-li="down" ${idx === items.length - 1 || opts.readOnly ? "disabled" : ""} aria-label="Move item ${idx + 1} down" title="Move down (Alt+\u2193)">${icon("chevronDown").value}</button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm li-del" data-li="remove" ${opts.readOnly ? "disabled" : ""} aria-label="Remove item ${idx + 1}" title="Remove">${icon("trash").value}</button>
        </div>
      </div>
      <div class="li-grid">
        <div class="field li-name"><label>Item name</label><input class="input" data-f="name" value="${esc(it.name)}" placeholder="Service name" ${ro}></div>
        <div class="field li-desc"><label>Description</label><textarea class="input" data-f="description" rows="2" placeholder="What is included (optional)" ${ro}>${esc(it.description)}</textarea></div>
        <div class="field"><label>Quantity</label><input class="input" data-f="quantity" type="number" step="any" min="0" inputmode="decimal" value="${esc(it.quantity)}" ${ro}></div>
        <div class="field"><label>Unit</label><input class="input" data-f="unit" value="${esc(it.unit)}" list="li-units" ${ro}></div>
        <div class="field"><label>Unit price</label><input class="input" data-f="unitPrice" type="number" step="0.01" min="0" inputmode="decimal" value="${it.unitPrice ? fromMinor(it.unitPrice) : ""}" placeholder="0.00" ${ro}></div>
        <div class="field"><label>Discount</label><div class="input-group">
          <input class="input" data-f="discValue" type="number" step="any" min="0" inputmode="decimal" value="${esc(dVal)}" placeholder="0" ${ro}>
          <select class="input li-dtype" data-f="discType" aria-label="Discount type" ${ro}><option value="percent" ${dType === "percent" ? "selected" : ""}>%</option><option value="fixed" ${dType === "fixed" ? "selected" : ""}>Fixed</option></select>
        </div></div>
        <div class="field li-total"><label>Line total</label><div class="li-total-val num" data-total>${esc(formatMoney(lt.total, { currency: opts.getCurrency() }))}</div></div>
      </div>
    </div>`;
    }
    function render16(focusIdx = null, focusSel = null) {
      container.innerHTML = `<datalist id="li-units">${UNITS.map((u) => `<option value="${u}">`).join("")}</datalist>
      <div class="li-list">${items.map(rowHtml2).join("")}</div>
      ${opts.readOnly ? "" : `<div class="row" style="margin-top:12px">
        <button type="button" class="btn btn-soft" data-li="add">${icon("plus").value} Add item</button>
        <button type="button" class="btn btn-ghost" data-li="add-service">${icon("services").value} New library service</button>
      </div>`}`;
      container.querySelectorAll(".li-row").forEach((row) => {
        const idx = Number(row.dataset.idx);
        if (opts.readOnly) {
          row.querySelector("[data-picker]").remove();
          return;
        }
        createCombobox(row.querySelector("[data-picker]"), {
          items: svcItems(),
          value: items[idx].serviceId,
          placeholder: "Choose from service library\u2026",
          onSelect: (sel) => {
            const s = opts.services.find((x) => x.id === sel.value);
            if (!s) return;
            items[idx] = {
              ...items[idx],
              serviceId: s.id,
              name: serviceName(s, opts.getLang()),
              description: s.description || items[idx].description,
              unit: s.unit,
              unitPrice: s.rate || items[idx].unitPrice
            };
            render16(idx, "[data-f=quantity]");
            emit();
          }
        });
      });
      if (focusIdx !== null) {
        const target = container.querySelector(`.li-row[data-idx="${focusIdx}"] ${focusSel || "[data-f=name]"}`);
        if (target) target.focus();
      }
    }
    function readRow(row) {
      const idx = Number(row.dataset.idx);
      const v = (f) => row.querySelector(`[data-f=${f}]`).value;
      const dType = v("discType");
      const dRaw = v("discValue");
      items[idx] = {
        ...items[idx],
        name: v("name"),
        description: v("description"),
        quantity: toQty(v("quantity")),
        unit: v("unit"),
        unitPrice: toMinor(v("unitPrice")),
        discount: dRaw && Number(dRaw) > 0 ? { type: dType, value: dType === "fixed" ? toMinor(dRaw) : Math.min(Number(dRaw), 100) } : null
      };
      row.querySelector("[data-total]").textContent = formatMoney(lineTotals(items[idx]).total, { currency: opts.getCurrency() });
    }
    const move = (idx, dir) => {
      const j = idx + dir;
      if (j < 0 || j >= items.length) return;
      [items[idx], items[j]] = [items[j], items[idx]];
      render16(j, "[data-li=" + (dir < 0 ? "up" : "down") + "]");
      emit();
    };
    container.addEventListener("input", (e) => {
      const row = e.target.closest(".li-row");
      if (row && e.target.matches("[data-f]")) {
        readRow(row);
        emit();
      }
    });
    container.addEventListener("change", (e) => {
      const row = e.target.closest(".li-row");
      if (row && e.target.matches("select[data-f]")) {
        readRow(row);
        emit();
      }
    });
    container.addEventListener("keydown", (e) => {
      const row = e.target.closest(".li-row");
      if (!row || !e.altKey) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        move(Number(row.dataset.idx), -1);
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        move(Number(row.dataset.idx), 1);
      }
    });
    container.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-li]");
      if (!b || b.disabled) return;
      const row = b.closest(".li-row");
      const idx = row ? Number(row.dataset.idx) : -1;
      const act = b.dataset.li;
      if (act === "add") {
        items.push(emptyItem());
        render16(items.length - 1);
        emit();
      }
      if (act === "remove") {
        items.splice(idx, 1);
        if (!items.length) items.push(emptyItem());
        render16(Math.min(idx, items.length - 1));
        emit();
      }
      if (act === "up") move(idx, -1);
      if (act === "down") move(idx, 1);
      if (act === "add-service" && opts.onAddService) {
        const s = await opts.onAddService();
        if (s) {
          opts.services.push(s);
          const blank = items.findIndex((i) => !i.name && !i.unitPrice);
          const line = { ...emptyItem(), serviceId: s.id, name: serviceName(s, opts.getLang()), description: s.description, unit: s.unit, unitPrice: s.rate };
          if (blank >= 0) items[blank] = { ...line, id: items[blank].id };
          else items.push(line);
          render16();
          emit();
        }
      }
    });
    render16();
    return {
      /** Language changed: swap names that still match the library name. */
      relabel(oldLang, newLang) {
        items = items.map((it) => {
          const s = it.serviceId && opts.services.find((x) => x.id === it.serviceId);
          if (s && it.name === serviceName(s, oldLang)) return { ...it, name: serviceName(s, newLang) };
          return it;
        });
        render16();
        emit();
      },
      refreshTotals() {
        container.querySelectorAll(".li-row").forEach(readRow);
      },
      getItems: () => items.map((i) => ({ ...i }))
    };
  }

  // js/payments-data.js
  var getPayment = (id) => get("payments", id);
  var paymentsForInvoice = (invoiceId) => getAllByIndex("payments", "invoiceId", invoiceId);
  var byPaymentOrder = (a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || "").localeCompare(b.createdAt || "");
  async function listPayments() {
    return (await getAll("payments")).sort((a, b) => -byPaymentOrder(a, b));
  }
  var normTxn = (s) => String(s || "").trim().toLowerCase().replace(/\s+/g, "");
  async function checkPayment(invoice, data) {
    const errors = [];
    const warnings = [];
    const pays = await paymentsForInvoice(invoice.id);
    const active = pays.filter((p) => !p.reversed);
    const total = documentTotals(invoice).total;
    const due = total - paidAmount(active);
    if (invoice.status === "draft") errors.push("Issue the invoice before recording payments.");
    if (invoice.status === "cancelled") errors.push("This invoice is cancelled.");
    if (!(data.amount > 0)) errors.push("Enter an amount greater than zero.");
    else if (data.amount > due) errors.push(due > 0 ? `The amount is more than the balance due.` : "This invoice is already fully paid.");
    if (!data.date) errors.push("Enter the payment date.");
    else if (data.date > todayISO()) errors.push("The payment date cannot be in the future.");
    if (!data.methodId) errors.push("Choose how the payment was made.");
    const txn = normTxn(data.transactionId);
    if (txn) {
      const all = await getAll("payments");
      const same = all.find((p) => !p.reversed && normTxn(p.transactionId) === txn);
      if (same) errors.push(`Transaction ID ${data.transactionId.trim()} is already recorded as ${same.id} (${same.date}). The same payment cannot be recorded twice.`);
    }
    const twin = active.find((p) => p.amount === data.amount && p.date === data.date && p.methodId === data.methodId);
    if (twin) warnings.push(`A payment of the same amount, date and method is already recorded (${twin.id}). Is this a second, separate payment?`);
    return { errors, warnings, due, total };
  }
  async function recordPayment(invoiceId, data) {
    const methods = await getPaymentMethods();
    const method = methods.find((m) => m.id === data.methodId);
    const payment = await transaction(["documents", "payments", "counters"], "readwrite", async (tx) => {
      const inv = await req(tx.objectStore("documents").get(invoiceId));
      if (!inv || inv.type !== "invoice") throw new Error("Invoice not found.");
      if (inv.status === "draft" || inv.status === "cancelled") throw new Error("Payments can only be recorded on issued invoices.");
      const store = tx.objectStore("payments");
      const all = await req(store.getAll());
      const active = all.filter((p2) => p2.invoiceId === invoiceId && !p2.reversed);
      const due = documentTotals(inv).total - paidAmount(active);
      const amount = Math.round(Number(data.amount));
      if (!(amount > 0) || amount > due) throw new Error("The amount is more than the balance due.");
      const txn = normTxn(data.transactionId);
      if (txn && all.some((p2) => !p2.reversed && normTxn(p2.transactionId) === txn)) throw new Error("This transaction ID is already recorded.");
      const counters = tx.objectStore("counters");
      const row = await req(counters.get("id:PAY")) || { key: "id:PAY", value: 0 };
      let id;
      do {
        row.value += 1;
        id = `PAY-${String(row.value).padStart(4, "0")}`;
      } while (all.some((p2) => p2.id === id));
      await req(counters.put(row));
      const p = {
        id,
        invoiceId,
        invoiceNumber: inv.number,
        clientId: inv.clientId,
        currency: inv.currency,
        date: data.date,
        amount,
        methodId: data.methodId,
        methodLabel: method ? method.type === "custom" && method.methodName ? method.methodName : method.label : data.methodLabel || "",
        transactionId: String(data.transactionId || "").trim(),
        reference: String(data.reference || "").trim(),
        notes: String(data.notes || "").trim(),
        reversed: false,
        receiptId: null,
        createdAt: (/* @__PURE__ */ new Date()).toISOString()
      };
      await req(store.add(p));
      return p;
    });
    await logAudit("payment.record", { label: `Payment ${payment.id} recorded for ${payment.invoiceNumber}`, ref: payment.invoiceId });
    notifyChange("payments", payment.id);
    return payment;
  }
  async function reversePayment(paymentId, reason) {
    if (!reason || !reason.trim()) throw new Error("Give a reason for the reversal.");
    const p = await transaction(["payments", "documents"], "readwrite", async (tx) => {
      const store = tx.objectStore("payments");
      const pay = await req(store.get(paymentId));
      if (!pay) throw new Error("Payment not found.");
      if (pay.reversed) throw new Error("This payment is already reversed.");
      pay.reversed = true;
      pay.reversedAt = (/* @__PURE__ */ new Date()).toISOString();
      pay.reversedReason = reason.trim();
      await req(store.put(pay));
      if (pay.receiptId) {
        const docs = tx.objectStore("documents");
        const rc = await req(docs.get(pay.receiptId));
        if (rc) {
          rc.status = "void";
          rc.voidReason = reason.trim();
          rc.voidedAt = pay.reversedAt;
          rc.history = [...rc.history || [], { at: pay.reversedAt, action: "void", note: reason.trim() }];
          rc.updatedAt = pay.reversedAt;
          await req(docs.put(rc));
        }
      }
      return pay;
    });
    await logAudit("payment.reverse", { label: `Payment ${p.id} on ${p.invoiceNumber} reversed: ${p.reversedReason}`, ref: p.invoiceId });
    notifyChange("payments", p.id);
    return p;
  }
  function receiptFigures(invoice, payments, payment) {
    const total = documentTotals(invoice).total;
    const active = payments.filter((p) => !p.reversed && p.id !== payment.id).sort(byPaymentOrder);
    const earlier = active.filter((p) => byPaymentOrder(p, payment) < 0);
    const previous = paidAmount(earlier);
    const cumulative = previous + payment.amount;
    return { invoiceTotal: total, previous, current: payment.amount, cumulative, remaining: total - cumulative, earlierCount: earlier.length };
  }
  async function createReceipt(paymentId, { language = null } = {}) {
    const pay = await getPayment(paymentId);
    if (!pay) throw new Error("Payment not found.");
    if (pay.reversed) throw new Error("This payment was reversed, so no receipt can be made for it.");
    if (pay.receiptId) {
      const existing = await get("documents", pay.receiptId);
      if (existing) return existing;
    }
    const invoice = await get("documents", pay.invoiceId);
    if (!invoice) throw new Error("The invoice for this payment was not found.");
    const payments = await paymentsForInvoice(invoice.id);
    const fig = receiptFigures(invoice, payments, pay);
    const lang = language || invoice.language;
    const methods = await getPaymentMethods();
    const ctx = await liveContext({ type: "receipt", paymentMethodIds: [] });
    const number = await takeNextNumber("receipt", /* @__PURE__ */ new Date(pay.date + "T12:00:00"));
    const client = invoice.snapshot?.client || invoice.client || null;
    const receipt = {
      id: newId(),
      type: "receipt",
      number,
      status: "issued",
      language: lang,
      bnNumerals: invoice.bnNumerals,
      currency: invoice.currency,
      issueDate: todayISO(),
      paymentDate: pay.date,
      paymentId: pay.id,
      invoiceId: invoice.id,
      invoiceNumber: invoice.number,
      quotationNumber: invoice.quotationNumber || null,
      clientId: invoice.clientId,
      client: client ? { ...client } : null,
      projectTitle: invoice.projectTitle || "",
      amount: pay.amount,
      payment: { id: pay.id, date: pay.date, method: pay.methodLabel, methodType: methods.find((m) => m.id === pay.methodId)?.type || "", transactionId: pay.transactionId, reference: pay.reference },
      figures: fig,
      notes: "",
      snapshot: { ...ctx, templateVersion: TEMPLATE_VERSION, client: client ? { ...client } : null, figures: fig, frozenAt: (/* @__PURE__ */ new Date()).toISOString() },
      history: [{ at: (/* @__PURE__ */ new Date()).toISOString(), action: "issued", note: pay.id }],
      archived: false,
      createdAt: (/* @__PURE__ */ new Date()).toISOString(),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    const saved = await transaction(["payments", "documents"], "readwrite", async (tx) => {
      const ps = tx.objectStore("payments");
      const fresh = await req(ps.get(pay.id));
      if (fresh.receiptId) return req(tx.objectStore("documents").get(fresh.receiptId));
      if (fresh.reversed) throw new Error("This payment was reversed, so no receipt can be made for it.");
      await req(tx.objectStore("documents").add(receipt));
      fresh.receiptId = receipt.id;
      await req(ps.put(fresh));
      return receipt;
    });
    if (saved.id === receipt.id) await logAudit("receipt.create", { label: `Receipt ${number} created for ${pay.id} (${invoice.number})`, ref: receipt.id });
    notifyChange("documents", saved.id);
    return saved;
  }
  async function saveReceiptNote(receipt, notes) {
    receipt.notes = String(notes || "");
    receipt.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    await transaction(["documents"], "readwrite", (tx) => req(tx.objectStore("documents").put(receipt)));
    notifyChange("documents", receipt.id);
    return receipt;
  }

  // js/modules/payment-dialog.js
  async function openPaymentDialog(invoice) {
    const methods = (await getPaymentMethods()).filter((m2) => m2.enabled || (invoice.paymentMethodIds || []).includes(m2.id));
    const first = await checkPayment(invoice, { amount: 1, date: todayISO(), methodId: "x" });
    const due = first.due;
    if (first.errors.some((e) => /Issue the invoice|cancelled/.test(e))) {
      toast(first.errors[0], "error");
      return null;
    }
    if (due <= 0) {
      toast("This invoice is already fully paid.", "warning");
      return null;
    }
    const m = (v) => formatMoney(v, { currency: invoice.currency });
    const preferred = methods.find((x) => (invoice.paymentMethodIds || []).includes(x.id)) || methods[0];
    let result = null;
    await modal({
      title: `Record payment for ${invoice.number}`,
      size: "lg",
      body: html`<form id="pay-form" novalidate>
      <div class="pay-due">
        <div><span class="small muted">Invoice total</span><strong class="num">${m(first.total)}</strong></div>
        <div><span class="small muted">Already paid</span><strong class="num">${m(first.total - due)}</strong></div>
        <div><span class="small muted">Balance due</span><strong class="num" style="color:var(--c-primary)">${m(due)}</strong></div>
      </div>
      <div class="form-grid" style="margin-top:16px">
        <div class="field"><label for="pay-amount">Amount received<span class="req" aria-hidden="true">*</span></label>
          <div class="input-group"><input class="input" id="pay-amount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" value="${fromMinor(due)}"><span class="addon">${invoice.currency}</span></div>
          <div class="row" style="gap:6px;margin-top:6px">
            <button type="button" class="chip" data-fill="${fromMinor(due)}">Full balance</button>
            <button type="button" class="chip" data-fill="${fromMinor(Math.round(due / 2))}">Half</button>
          </div></div>
        <div class="field"><label for="pay-date">Payment date<span class="req" aria-hidden="true">*</span></label><input class="input" id="pay-date" name="date" type="date" value="${todayISO()}" max="${todayISO()}"></div>
        <div class="field"><label for="pay-method">Payment method<span class="req" aria-hidden="true">*</span></label>
          <select class="input" id="pay-method" name="methodId">${methods.length ? methods.map((x) => html`<option value="${x.id}" ${preferred && x.id === preferred.id ? raw("selected") : ""}>${x.type === "custom" && x.methodName ? x.methodName : x.label}</option>`) : html`<option value="">Add a payment method in Settings first</option>`}
            <option value="cash">Cash</option></select></div>
        <div class="field"><label for="pay-txn">Transaction ID</label><input class="input" id="pay-txn" name="transactionId" placeholder="e.g. bKash TrxID or bank reference" autocomplete="off"></div>
        <div class="field"><label for="pay-ref">Reference</label><input class="input" id="pay-ref" name="reference" value="${invoice.number}"></div>
        <div class="field"><label for="pay-notes">Private note</label><input class="input" id="pay-notes" name="notes" placeholder="Not printed"></div>
        <div class="field span-2"><label class="check"><input type="checkbox" name="receipt" checked><span>Create the payment receipt now</span></label>
          <div class="row" style="gap:8px;margin-top:8px" data-receipt-lang>
            <span class="small muted">Receipt language</span>
            <div class="segmented"><label><input type="radio" name="rlang" value="en" ${invoice.language !== "bn" ? raw("checked") : ""}><span>English</span></label><label><input type="radio" name="rlang" value="bn" ${invoice.language === "bn" ? raw("checked") : ""}><span>বাংলা</span></label></div>
          </div></div>
      </div>
      <div class="alert alert-error hidden" id="pay-errors" style="margin-top:12px"></div>
    </form>`,
      actions: [{ label: "Cancel", value: null }, { label: "Save payment", value: "save", kind: "primary" }],
      onOpen: (el2) => {
        el2.addEventListener("click", (e) => {
          const f = e.target.closest("[data-fill]");
          if (f) {
            el2.querySelector("#pay-amount").value = f.dataset.fill;
          }
        });
        el2.querySelector("[name=receipt]").addEventListener("change", (e) => {
          el2.querySelector("[data-receipt-lang]").classList.toggle("hidden", !e.target.checked);
        });
      },
      onAction: async (v, el2) => {
        if (v !== "save") return true;
        const f = el2.querySelector("#pay-form");
        const errBox = el2.querySelector("#pay-errors");
        const methodId = f.methodId.value;
        const data = {
          amount: toMinor(f.amount.value),
          date: f.date.value,
          methodId,
          methodLabel: methodId === "cash" ? "Cash" : "",
          transactionId: f.transactionId.value,
          reference: f.reference.value,
          notes: f.notes.value
        };
        const check = await checkPayment(invoice, data);
        if (check.errors.length) {
          errBox.innerHTML = check.errors.map((e) => `<div>${esc(e)}</div>`).join("");
          errBox.classList.remove("hidden");
          return false;
        }
        errBox.classList.add("hidden");
        if (check.warnings.length) {
          const go = await confirmDialog({ title: "Possible duplicate payment", message: check.warnings.join(" "), confirmLabel: "Yes, save it" });
          if (!go) return false;
        }
        try {
          const payment = await recordPayment(invoice.id, data);
          let receipt = null;
          if (f.receipt.checked) receipt = await createReceipt(payment.id, { language: f.rlang.value });
          result = { payment, receipt };
          toast(`Payment ${payment.id} of ${m(payment.amount)} recorded${receipt ? `. Receipt ${receipt.number} created` : ""}.`);
          return true;
        } catch (e) {
          errBox.textContent = e.message;
          errBox.classList.remove("hidden");
          return false;
        }
      }
    });
    return result;
  }

  // js/modules/payment-panel.js
  async function askReversal(p, currency) {
    let reason = null;
    await modal({
      title: `Reverse payment ${p.id}?`,
      body: html`<div class="stack" style="gap:12px">
      <p style="margin:0">${formatMoney(p.amount, { currency })} on ${formatDate(p.date)}${p.transactionId ? ` (${p.transactionId})` : ""} will no longer count towards the invoice. The record stays in the history, marked reversed${p.receiptId ? ", and its receipt is marked void" : ""}.</p>
      <p class="small muted" style="margin:0">To correct a payment, reverse it and record the right one.</p>
      <div class="field"><label for="rev-reason">Reason<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="rev-reason" rows="2" placeholder="e.g. Wrong amount entered"></textarea><div class="error-text" role="alert"></div></div></div>`,
      actions: [{ label: "Cancel", value: null }, { label: "Reverse payment", value: "ok", kind: "danger" }],
      onAction: (v, m) => {
        if (v !== "ok") return true;
        const r = m.querySelector("#rev-reason").value.trim();
        if (!r) {
          m.querySelector(".error-text").textContent = "Please give a reason. It is kept in the history.";
          return false;
        }
        reason = r;
        return true;
      }
    });
    return reason;
  }
  async function mountPaymentPanel(container, invoice, { onChange: onChange2 }) {
    const all = (await paymentsForInvoice(invoice.id)).sort(byPaymentOrder);
    const active = all.filter((p) => !p.reversed);
    const total = documentTotals(invoice).total;
    const paid = paidAmount(active);
    const st = invoiceStatus(invoice, active);
    const m = (v) => formatMoney(v, { currency: invoice.currency });
    const canPay = invoice.status !== "cancelled" && total - paid > 0;
    mount(container, html`<section class="card card-pad pay-panel">
    <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <h3 style="margin:0">Payments ${badge(STATUS_LABEL[st], STATUS_TONE[st])}</h3>
      ${canPay ? html`<button type="button" class="btn btn-primary btn-sm" data-pp="record">${icon("plus")} Record payment</button>` : ""}
    </div>
    <div class="pay-due" style="margin-top:14px">
      <div><span class="small muted">Invoice total</span><strong class="num">${m(total)}</strong></div>
      <div><span class="small muted">Paid</span><strong class="num">${m(paid)}</strong></div>
      <div><span class="small muted">Outstanding balance</span><strong class="num" style="color:${total - paid > 0 ? "var(--c-primary)" : "var(--c-success)"}">${m(total - paid)}</strong></div>
    </div>
    ${total > 0 ? html`<div class="pay-bar" role="img" aria-label="${Math.round(paid / total * 100)}% paid"><span style="width:${Math.min(100, paid / total * 100)}%"></span></div>` : ""}
    ${all.length ? html`<div class="table-wrap" style="margin-top:14px"><table class="table stack-sm pay-table">
      <thead><tr><th>Date</th><th>Payment</th><th class="hide-sm">Transaction ID</th><th class="right">Amount</th><th>Receipt</th><th></th></tr></thead>
      <tbody>${all.map((p) => html`<tr class="${p.reversed ? "reversed" : ""}">
        <td class="nowrap">${formatDate(p.date)}</td>
        <td><strong>${p.id}</strong><div class="small muted">${p.methodLabel}${p.reversed ? html` · reversed: ${p.reversedReason}` : ""}</div></td>
        <td class="hide-sm wrap">${p.transactionId || "\u2014"}</td>
        <td class="right nowrap num">${m(p.amount)}</td>
        <td class="nowrap">${p.receiptId ? html`<a class="btn btn-sm btn-ghost" href="#/receipts/${p.receiptId}">View receipt</a>` : p.reversed ? html`<span class="muted">—</span>` : html`<button type="button" class="btn btn-sm btn-soft" data-pp="receipt" data-id="${p.id}">Create receipt</button>`}</td>
        <td class="right">${p.reversed ? badge("Reversed", "error") : html`<button type="button" class="btn btn-sm btn-ghost" data-pp="reverse" data-id="${p.id}" title="Reverse this payment">Reverse</button>`}</td>
      </tr>`)}</tbody></table></div>` : html`<p class="muted" style="margin:14px 0 0">No payments recorded yet.</p>`}
  </section>`);
    const api = {
      async recordPayment() {
        const r = await openPaymentDialog(invoice);
        if (r) onChange2();
      }
    };
    container.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-pp]");
      if (!b || b.disabled) return;
      b.disabled = true;
      try {
        if (b.dataset.pp === "record") await api.recordPayment();
        if (b.dataset.pp === "receipt") {
          const rc = await createReceipt(b.dataset.id);
          toast(`Receipt ${rc.number} created.`);
          navigate(`/receipts/${rc.id}`);
        }
        if (b.dataset.pp === "reverse") {
          const p = all.find((x) => x.id === b.dataset.id);
          const reason = await askReversal(p, invoice.currency);
          if (reason) {
            await reversePayment(p.id, reason);
            toast(`Payment ${p.id} reversed.`);
            onChange2();
          }
        }
      } catch (err) {
        toast(err.message, "error");
      } finally {
        b.disabled = false;
      }
    });
    return api;
  }

  // js/exports/fonts-data.js
  var FONT_FACE_CSS = "@font-face{font-family:'Inter';font-style:normal;font-weight:400;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:400;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:400;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Inter';font-style:normal;font-weight:500;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:500;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:500;font-display:swap;src:url(data:font/woff2;base64,d09GMgABAAAAACjIABAAAAAAUdgAAChmAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGmAbm3YcgQgGYD9TVEFUQACCdhEICups004LgywAATYCJAOGVAQgBYUWB4RBDAcbdUMzA8HGEQCGzzsnivJFOS75rxO4IUOrAf1is71aKMjBqn/VlYmVo6Y1kZFZ0Vkvn73Tk0fl2Z1MJu/4M2U9LGGL0BGanKKVoH7s2d69j5lmtyjijSZijWoWSeWTTBtD1TdEc9ZsSMBDSNCEhBCiJMQIeNSIGAkaIHgIXrzmV2pCTRxqctbr3VE7qZ315L8tz3/cS5573yyVjrzjmwSkVZAIBDEopWP+06GZiz5wIGx/6X3KlGnL/f9m/kykMgOtrz+vqVy4JNkuSbPn0ZbnAr/wuyKebT2piEW6X8AA4OGceTHh3+m98AXkMbV8aRoAkEDg3+ssW7195zl7N/TjEOxmclw5KRqs2CnqcNFJT18rfT3rwPaB7COwfWj7gBOfd3bkTbhC7ggqyyHGMm1Sc5WiTp9JXzBADH+vHondK3VxKSOUofZvZiNTr9wanhssE6Inel7h1qS0soxNo5+Jii9iwkZ8YQEGKb2TVoAJx8IG4dKCFKkDadMG0qcPZNBikKUOgRxxFuSW2yB3PBAEAgFagxUBvDZAWxotEPPuDXbAftpSxwfEZ73tzYD4qt3XBIjvvZ0tgA0OUD8rCKwwfF5Ilfa9aG8Bn9+YDLAfmvYsiK2aGUK3FyhlnEaoYCiQcECUq2JwY4tEQiAjSIQW2RbN/VP+f+kZ4msf2z5Pq5/7JIAfQs/6s4Yoyn7qgfcUZFBoEAz2/37o+/7S533ar3q/N3u153uyh9sTsbfbu7FruqzDndNpHWpP29vc2lbWU3uLqrmBLKyw2eU2veQSFpXo3BS6kbBgGIB+58+8zU+4qvE8yePcHRg0the/nLPDHs/B7M7WYddnVZbki+3PypTOyUC6r6o1jalJeZtTvBe3xjCsKpLkRzAsO/SQkhweH1TCITj45B+/LwXIrMSpjngiHnRMhMHG8zn9R8Mnzi9yPjjLrPhCGb6SNtKQSb48nhkSCxKBwOfbcymTKx0dx1fwSWj6UVBmT7xthkl4TjA126UMl1KNp2nXb4g5TBntK7YlIfCf7Xn1BASHcamRmOJ8PgL387t4HAaMwWUQ0gXZlkv4933MQQPzgfnwigbnfwA/82yOzBKGBmSS5ogaEtgMTGFaYKZkyMMnmIttiEUCClGMs3Fa262MRYJuXoi2wx3RhUuQjmxsxF5UgjoPE/rSAgFiUYBZmI1GbC7vhgBMbDAahkJ/7vk8iTjEIQ5xQdzLFOp6D2Gt9goHa1SCAy3PnmAlSpCS62tWmT8svSH1zXaHbpuxB77aP0l1nDN+tUtH2xi9l+GdzHoe1Pao705hTV/blq23HWoGkLq9XqauVmDRXbgs83ipe/9w7O9dG6+O4g8Xh2ncj2KShUJR4LEEDNweh5qlD0nvhQneLlMfi/mu0quDRutJim/oxv3R3ZPQ71mxM659mjmsbZ9uejEdnqnsuZIW0ntFdl93xNLWDUNzsPke6vhTb02lvq3WYNG0ifbGPLxpaBhd7S380QglIkSKgoSWIBkeARdfpnwFRMQk5BSUVNQ0tIqYWNk4eJQoVaaCV7UaPrXa9Rs0ZKJJJptimvkWGLbQIosttcxyK6y0ymoj1lpnvQ022mSLrbbZbpfd9thnvwMOOuSIk0457axLLrviqlFjYAqFCoUWLhxapEjIG0ALpASBlCTQkkUEvMAgiAhcgcAXMNkCRiRgJAJGLmIoOGR4CNMR4bQiUpEIZkoMZWYFsYsojupQxdxC+fhBShGQMhGkXEAqRJBKEa0qMUi1WnB1AqVdxOpPjDNoCoSpIt60RJgFFoNZmgizzEohVolwIzcHWWuTYJttB9n39qtBIuSoE4KcFHCnRKjTAu6MgDnLEF3GHPsRrouIMCpijZXHgeEADss+CgtXJGYkwteKKbMImHwRpcALY6zEBDGkEYkIP5iaYBRvjPAhNkQ8B0N0JUs/hlcY/fTnB/EhEtT2HbTPcIp+qPlSRyIItZpqjBEbQU+JjCLHQcw4iBNGN0YSCoM0gwOm5O2uvnpb9n5O52j2p+VN1VD0xBxdGVoSUlAJPijwOo66H/337+iocZJrjozoBkB4QoSJl4hr52YSyHpOjUvJZ2sYmLlccK1G/QaeJ6/cVNPNMNOs503CHT3ptDPGBMtTQ16/oqzjVENprFoFVYEPr+EDfIBxnXAYlFgGcHCRRiEBNCSokJPlFaolqgF8UAsn4bRsLsXvOEjZJfWaQnv9YHQYQLxS+3mU0NfaHGtUSaMreS8jKG5CDQJDMBEmwWSYoq5k1FXgejUkTyHIUSFeAB90gStwFa4zNKhCvMFleL2D10aZ6+FCf89vw2yKXULsT6Smytj2zN8KQlUCIMULtt+bOzWWCe/dcSmrZEmhHey3FKW+e04u8KTkTwggL7YYsDS/gNiIH5lox9Uuhi+5eAkWrjSpwXlg6E3Q0mP3QPmcFYBuANm7LYDBgkEgoWCA7hfa8Js48qq+E4IAOLK9sx6CjcBwaxoWc5bjXZNoB/0JIIcR3QVRLuBRddVLSCCEAzpIfUqu9ijTZ+g1wkuzy36HHXfKZ4gXW0/3ar/pk4GC4EGhxDPiHRFLJBBJRCoxn7g7dUFCf/6MnyAiJUqUKNdvvdhmb9dRJ53rbxUgqAx7SrwlJhKT++eFpf4F1Pd7b99pfjPHl/b6Xtsre3Ev7Pk9U9fUJg7/fnzlpbvuuDbw4SUAfLj3w8Yfhn9I+d57ehEEYAEAmBOYN4eegScvfQkqd7WFaGF0woWoF6pBsEZNL4U46DU5X3md7l6dyBD1s0sAm52PAW9upeMpoNsnAEpfINvP6JDJi0OAdecy84MgRt/QvrRGIIAYhgDULHU9icB2CSTrtY42etwchNlkJIRLNlZ7sKbaQv0yDVdTPzro+PCNB0ytWHTsYxLKasaoiXB9wo/NRtXd6QRnsgwwwlorOqO48v16I6+Gvp6SJlfnYpVlmtMSo1+/APKX1JuVzdxoC/QT3+Y/vVYjh3Vzsau28oGVQRAT76ZJL3raW9aHYJ0t7DqN3C/d1Dn2e2XPiWEArlbdbyaHrdbYRVLVaqEwmt2gyIwFOXFonu33QV0XkH3zceqXddYmyAFQRL5tRR1eC/xHjTwmkZ/ziG70gvD6L4Xo4gJDz3oEOP0eeDwAJ0yv1fp39dK0H5+M0DI5H+XgPKfde39ekKUETWSgEGscJuQJZLdAtoKK2nHhM7qNNh1kWKC6WS90l3OsaB4EzQfdH0lRrnR37G+gPXlH6ep3N988pdBtnQJs0G/i5xr6gMm7DTf2LYCEXT5aNXstW2IaFFWHbwnOZUiiA7mDxSiIz5aVT+Z1mEZ78b8hHs33I8NjtFZcm9dBrt8FCASQfNqh62XWRa+sB9YobfrVNHmbjdM8sJsg9vHFMifPkR2ps127kSPaMP6Ms7BFI30AHtbc9pTNQ9dLenpkYD+yUevFUa+GLktf3tA9PkYqlsyd5qzn5NxO+nDUsbZS9gQ9xP7N8rv4PcrZQmpi13RNDqbpFgNpqHFAzsGRzlFBrtyS9jmyf3YgDjEu5OIOeq/dyf+GPpDXZ1UKunJ7eY0zZy3wVAVlbKwG02GLPtzmwk5NEaDaOrMGSuQ7fhOmKRSveSI06z1Ed7p3fzZnnu73O7q0ghYHWHflfmWRGoJZBlu+i2xtAXMOxVRQRP+LCnUvPuZCX/VU7+fzOTefXvLGOo7WzIObqO9B6f3nbCuowrn7Y+b53Ya02bonMpkxH13p7HTlm3VFN+rx2DRK4eu5/d0TorVexec87C2Tej/PV9Swf8ZvdE6f/AV1D9HVHrxY8WBQp+RTfhsORmuh35/FJMQTMVQhPkbKpKclUn/3ntJ+SiOP3VucPFfULKvm8u1JgUhQfxph0ma4MZyM5sedS5ssZV1V7lqdnaorgmw+/3Wd1FXUILTMEsxmLrxaA1cPS0o44k+rOI0AgIuT2aC9pb2vhytTN4prM6UcUXi7rog1ikLf1aoSVkGBZQyTnmmpgWce8oAzY8iDx/k1H2kqBZUAhTmgBllVUIZ1VEGENM2rirC2ZH93GcMcciCb7oiK8uFpseRqDnQq1SpqVHNQu80zbHKIgi7uLqfKqXRhZ3mw89yk5THIhmCXqW++lFL6MBKRyaao7wSNAvOSFo6YnRTdI0aQAh4foejGA8tIJWGYeTIP6tHf3dOL8odeyCX6HrmpMHfwOcqpFCacCvTzmt4+G3Amu71B/r2SqjjSqHaWNuvd5bG/KynaJPX1imqETInx2BExFlSaT6daS2cqIQbFohyJsWEdpgYoGDV1aTNlqnmeLsR6GYwqcXNps/FyvxSo79jTRSiZxUY6DdSWkJUSsWGNG1Go2/xsNZqOUsIpDJfv7yxqB6MwR7w6C0QZSABiy7mi70ujTJ4PPZCgQq8tP7dLuU5D5BDpJqj04aasqYe5OkaKIRAihwt2szcWBShIKG8TgsREXe4MLOC8S1lyCHk0HCsXm52rfS6nKXNSfvNb2eEOefxRkBTpOYJWyQxRWNq1tp6+RXc3azXTOxX8l91LFjfGK7TeHy6WLCKkn4Bc8WHs7/7YDGdjs8wkeY2HCe+8SzmFbVZ6gj6szqzmuDzdLiUtWaluWn7vlFGjCmgia0hKX3uUz6HHaROuXI4+JC1/AkUZaoRfKGeLOmuSf98afxNzPAvivK4gX6pedPDALNqu6TXmPl/hftJfFUPPXWmkpYJkYNhmOYffQyCToNeGtk7O6uJsrpfbixaVVpPWVkQ1SgfgpTHQ/Wx7cRYrZWKlZVSTVRHSBZl8jMej8GeFGv/gbm0tt0uVr1YVtAxBq16AJ5B17ZnorBfg8O9GHhuvPtjvFsPAm7ynhXimvitO7B/sqyDeiecS7zVA+CTacG0pQN9d6QEDgZMMzFFBwf7dZfTdxrNkkfTYduh0WDTKMXean5Ekrm1bw8YidF6QPjHN7NTY+3ks+krphK8Pzt1GM4u/OdSzN10fhkf15OVRk54hQpWGKNlYRu+ixq+YqOjod5PqDumE3FyYlEOfyqfZdgzdU2H/fnS3pfI+Z1U/1h59MJlDFmNxS0oe55NB9s/lczTSCeRTxrCTgyAyMWFWMOaO0xArhVFLk7eHLnbNvt/2HMLm28Ny/pYm0gQK1hRO6Niq5gDg2tD9rpO8pHczasd0xHeqcC5caNfs2Qq3UuK4wnKUWxtuRHFugz+o6fUD5h833zy1I7KEyFVMV5AE2Soo2l1M/Y6DZEcvhFG6l9IUL6nx2vP2SaGd0MUpqZ/WbHv+JqHLB76i1W5N3EbC/avu/biEOWcdtNQCoRziErIoYPbi8VQFBX53klth7RBsemO6uUhlxTzs3Txm8YdKdzZljmPoxndvpnqRcY+EV0vAh/I71c76sGykp9yjSxm3T12awoaqnIOd+3uIKAn5Cs2raKHcKW6HY4TOoenS4q55m9gl+7bz/IS0JEpz2Z0X8RELYpWwDUYvsz87MdqMHcd23/EYrebuPrpjFMUdtTSG+NWQcLUyozaEG/EzBuZr2cZyBjjCrFiSBbmlREBXKtj+Y67OrANRle1cDhG2nFCw7ymco+0aD3U6V6a6QjwIiOwlRfLw7MbL+4VAfe2igXoB4fDtYbkNCpreiO7kPsed8n27iUeeU3LN9jz16+PSVznIlDN9jcpkHqdLZPjYAqdDzM1fsv8hBufZNvp7yeZyMQ2A201ChNuqYkER5ajl7DO38wcItygdPK8Tct3/KB5zp9DTVjBayATIQYYZFKVaEShB2qQp4LvW7PCe359BwaoX/AtrVVb1WnCmdQGRz1i7V/saLCUd89Kdrd5jxGWCDJmHKLO9v7eYOMxvrA/u9fAWp0y7C0COzl9/WsrCTeob+YvuzIVUm7KYyJQJlqZeq6I5ad5rqRw0dzjgjjyvf26ZcnUKyDCcKMuNuwFmj07HuKJtsubGKThzquWPnjLW5NGI48Dss7+WtRDNf5iWoZ2oR9mz4bdaGZu/j5TszmsCxO/LCZbfi3iNBpcHjS9qfsf0Yp+6X5T4YdKM+fQFePwCOm0KHj8FHH5PeWEKK+8JxqXPz+IYE60U69ZavKiqqdzCPJtlCIu/gsU445fRJ6YkLx5acko7MH+7IsYd7ZS1Nk7B2VPscLB3FAOpMRD3pBl4sQu3YIZpKe2m7X3pqZSbVvLNPtOc+fVPKVpIvWOn3ZlGuWOl3hko6q/6x+t2KvgvfbIvhlAtaUiIOSmJcXKYysxMjtrFOGhX2irdcSaCI8qIbj8hQ7uZbIlAU19aFdagVFxWBKckJB/pU+ChKcbYBGhpHrj0wGDubGw0dJu1pm59fbpOo5ZE0Gt1BAOJTNSv+igcEc8dLanT9Ri95el+Oq2oM0Wn06VE01LfjbpUHRA8dHitepGp+NKeLYMphjWBaCm/vXjxgoVFhq/lVHtcnqaOneMW8tM08vyvVbamNJ3Pnj7nx2NDKXx5YW6ehbx90XtKCCU1573xazLpuJDuL6BirPg1ki9w1coyxbMJRsKKwvlPq7CSufhVAIUxq4J4bnrVU1+PvpKMJsKqwuE31UzxF/g1QPk35tRpAbL2QFT7ijK+Zat2q5fftmIfMtp3QhB7CmhmX7Jdum6/ftl2edQObrRMwTmI9j/My9HF0S65H6Q9Kf+3HEgLNF/ovRF2q+7nvzqA8rmSZuaVl/Kk1kZX5uaOTs6mBqfL0uQUbOrqKEvqnc/jrknqKytN6h3h8uYn9YKe5kdJ4YlBn6dPDKJc9Y11ZQA5bj9+wqkyk7TM7L/4PH3acL76upxuTeArvewsR35ehtdWvnzSENwFfidzySo5cxTuCHM4NcL8yr5sb35lzOGqK7WJ7BKjvICxyJ4glnik+Xp8HZkr4eVQbjMm8rX+NqahNeAFzDXVI40jerf6sf9h9c1LCWFwVBS8o/jcifDnIPmUqoGfX67Qi5t6cl25Xgy6SlCXyOZp8F9wJWaFM1kW5ojCFrd6MdFHYSrA54hQPemNemsH2x4nh3tiH2FlLgZfk1BBC3515EW6qCST71Xpc/21eRqBmyI3Urr+WpCn1BaJhRpR+rN4fEpYDAtMxja0Vb40Jg0AwoPKPpedKT7PW6IUMBW8gjxXI1dvbmJnOwp5VLWU78VUEaXM3Dydl6bFceQipVwp5BNTj7R88E64NHMz7x0r9bXk4xPUd6msdwC5zEJYou2aqvDF2mJLKC8SFC6GQBNfGRf8+MgLVuHnDWbIa67LUwO1VfeHhblKnVFcoBEnp0P4L6ZQ6ekxxuV6DNrkCZPB5VnSzNKMlEbJ9uX7B2r+0p5MiBKS70d4yzd3c7957W7a1bQcZK603Lfcu2y9bwWca57uO+7Qyc384gWCC3XsWBdLLUlnsQKTEKkKdqbJXuuQCXxV+YoMZ/SssBtINIL9KR5fGWvhelQDQ1KbbaLAWc6cbCyXT5uirCzswP5gvNgSL+3Z6fJs6SzNH2npXCOpNk/jeksFU/8cFn6gZ2WYguSI9kuxGM6aJBXA6cdQurHOqJtdkTfT3ua9uy9SnD0hVF16AHijc2ZaKpgEyY6ZiGVKMl2ZKy30tHJMYOwZw/ZYkKVjWxvuFL+Z5JTJs0mXlMmFYLhTYCPnqwg1Ehu/r0Zi4Nhj5leucyILWha51VsCFtYMp3eiwJ5dF7eF5kkxJ4B1/l73xi2W7ltjP7aMmBwrO7vcuW3+HHN9tHP61OngtyVjSyoo1zHlmJcUcKPlSoz64k0C5k+C+xb1ofUty53mzR2trk2bPd1Cf/wDWqmlNJ5vaZXn9dosmX3NMhf9p65zy8G8gMKiCIwFqBZqAEiSJPY4vD3+VIt/oHEAXMY6n5f+kRWL27yYdTpwyMirdGeA3skvVMq8qIHNXGsnnj321URkLiiTF6aRWwmWf+WBY9gwLXWFb2ztrVz4ndyRsaaRNEglhMO/doOdM2tE8HgOTJk20Tc2o7oADrF/g4owtRY89NnoM2ze/ky7Y0BgraTNtLWoNy0paWtZ7NFuJrc4MnorpDpDuZTV65joG27TV0gyegFldO6kgC8DZ5VKm8kmAzIwdqHUBpMWmLG9XJFRBB767Mw5Tq80YdfRFdPXI/Yj+P8RpI+WdGXkuZXZNN3ToqvCydtS+omBsWsl7j9LTTqROB2jSACfLomEpR18G0MTcmdufXszNof3D5JA/FZBuXrEnEMvyi0ssDawVMKahMmpJZWu+AyGcwcudUxGnn7VJmDqgCXQ9KgiseIhmAUrEvYMKitnzV/Yfy1w1WF3Owt16SRT1pUW0Dj67/Pu/0YnLD6y+tUlVfblv/1Fh0H+wbGToxMGDkl3rWoLDbWsWm3rPTDhxGhr/SbFyLxGEmXSpoOO1vmBzgXOSxsnptF3ftdctxFUTTyQdjit53X7U+fA5ogtET3fFQPywG5Dz+vDca0xr4/3AuL/ixpxlZWvihpwnSCA2/8PJgc/uJb3+lrpLudyJ7i+7ob+Btjy8Up29XikFn91TL0nHDDI1VXucn9RrA7ejPgxg2sgMTU51gHnxKASGE5YwaUbEjlEo60GqyO7YcpMdno8TWhRKDngjDSVgUZ4jWyht3venNKsAa9IKtKz/KEYieUf/0xm5tYkszisNL/CJBF7y8rF5YATpmvLE/dVVssHOvP0zKKY3UTnyh/wPEl6ik0sJFp/ZrOU6KdldxQoEB5W2T137twJ86oYhy+9CCaoMKMt/zjRasTLy1eiio1ChwtVWlBtEUtrPSXSSkAnq2vzs5sNBY2Qxeo0ZJoxC91t1piCou5CeX+Jp3CoRaqx5sk0CNl/6SNy4Lk27br/ukfgIeIaPCVO0pziJNOfPfF0W17KNBBBzrbSjyIilB6SMbu2ReAs8Ea3eTurYwvkWo0YE8kMh28z0XN8HQunT+lYOlDMWI13iMtkFRKKLClawoqTJ9tegTPcZCIqOIJ0nyR2MjIcqopmk9iYm/Mt1i5E+v/xgzNYnB+XcytRTyIaE7FCIqkA4N4lbn3uevYCndLOK/fX8Ik6FQMcWk1i4hjvPC4DnBmKzYuD1/uH5mzYO/jgxY+CybveXjzN0z179KLsJZeWlDZUNJvFyZnqQped2GxOd55M4/cn2oTRfpwzWo0I//MCSWRJL0Ds8qSDGnJ59RB6v2lWobeE7f2rQeAEvwEOUpFWJ1WXkwuyS8hyNaVO4Rb2t0lM+laJpH9ucSHe+ZbHe4t3FhYS7N/xdbIaUEmu6pwztzRr0CuSMq7sfxaM4sd95Y9wI9WID4evIIt5W7D6sBhhouOUgLUA58gvFleDveFoQmqwpYgjruieez6aPfBfp0RkZLfDI9WeCP8MIf8wzpCPKS/0mmTiOk+JxAtKyNGkgxE1B5+h8MqV8xg4P86JLEf8//O3Ti4X8NVeijLPiuJUcMuTWIWKFIxhMDNNRS9mqdt0ZXwnpi3VLNLHkjkZOEz/TgxaSdeCeGPc8ufWkD4CS4NnaeU0Hb+IRmmT9a6wrSBl7ARpWJwLqQqOsP2QJnLSM5zKyhazSJib82uSTRgNbt3EdviF3rcnU+CcGx9Ptgg7bmLBCVLfl/vYQYT1X85zEnoXYwNyZOOTZbFwfPfsbUIHvseC9z06hAlCb/muSYn0L8EOgFuYI8EDQ+eGzvUfDT6HGZhxc9bNfgCwHQF+9687+HB1nPJgA6/jWWlWttHIyE1UXHRueBaTcuyX1fXgxFIFZircNmRA9sWD539rzx0gKlccHp98r8fTO0bBz30mDo/D3+tx996gJO8GFXJT4l+TZ86nLyAkr6PTFiYTJgPftEpVzK4U58nPI56UQbBLpCmWDxymAv2pdM/+9gpd1fFiIbe92M3rLBbtsOmB5X62J56bZn+jiqPwawr7rpivlFL5n7Bdlf95ju/rTC8rM5dNEfMdZSxAmLxe3XaptVszbBzWDA80DAxfvO47L7S2A/FsbsT35Dqa0KeqyDFjTAQdQYFhZd3AxpTof5OrWMXUzKcHYA6aorWoPtuKem9vnPorQUbFobEsElnL6CvOjp82CZbDyk5JnH6/bUYxmLcT/298fBg+OVwd+7/LuM3jDXZO9VX3+2QZNZ5cGUmGup2imP86IaewSK3NMoqSRlbp5hg5883Ts6qqsqabzU3Xul3SbJyWVVOVc+sum/IlfpbVmhFQSJkBs62FLZe3sCxWZgKW5w8cuydV5IqeZD1VN9OIH0ZIZJY6QWpBE+qTk5H9M89IUZnHLYakhC0J7BFKHKCidt81MufsnLNDzd99+3HknuWX3z23Qcy8Q5NdRomU8/jbwNnKsh1ZO+m/UqYRUksZ9MlZUz72+j78/Z/xP/BwGVdLo6s4nLGJhs7jKcalxvihpnGUrPU0xjlmxj4GbT2I/GOPa+xohiZy3KY6MhGkD0kFXoF0+JkALSrJ4DeVVGY3V2dIk8DTmTxttgYdtEi88BkyNSYhMdhBt0grajqngDKK1eXRKt1um81RrOeoaHT9Hzk53SxWbU6uj8XqAv8E7bltZM7ZMWenkbnn7peRu28bmLN3zN5pYO6+C8IoaS9NYcbZwbj0EQHXmCSlWLf68OLqxnIz62yWAYu4gkU745f/eWqTX29tQDnxxh9VY92G0f9M1PWPVR9forQ3bwjzgHDUP2JyrmzvdW/caum6zleXq/PvlVZ9t7F840PzjCnTZ7jz2ppzwHnhjo0bN2xYtWn9uvU7128j1596OGSkczNZxbFktkzO5KnusuYXxySFTFcc/9z8priKd+x5na4OhoyyteU8OTi5un32HEwJj7KlfB85RGnKG2TjrBJJM9miX97+zAZ6XMNDAcpboQnbzxUZCl0WGCB7SYdmrN2NinrelJtN2E7P42icpIJMLWpfadgDfRLv67T4HyarZv+bj03ZNemLzTiqlJydtgnPyPeLlEJrI1WhrCPlyUENWVaZL2jWCZ2QTW9Xc4vQ7e42U0x2hiHhvG1yqzYpm2MkZWhyc7J1zTQT5IbhC79g0wwJxBSjojZJUGCmTNhso/9HdsCkAg7jBZV2Rsjm/Hw7S6SCK14xWoLAtx+nSkiHWmVryrK/kbdQZ5jLhRPbJGZtW77YbzDmNTXkqtL6to3zfs932HrVI3UFwtGSQT7/OV6Zxcar/+bp5SWuZFiWEnCzbU9sb68mikmUgsQkJoXESSxLFF15ydkgC+kRDXZIzGlv987++TScXCubMWfBBPL7s65/dv9OrlksTpuz9Qbx574Eo8JH8aQuXzqW8lNDfKaUjXeBHKRneqtKGJcO/hEcwk6J+N7/k/8Rhh2JeHnpCqOye15gZrmwTK4rdEB2dGl+lYk1F+sEkx5ilfYZFZjrUDn0ElMxxebAtiwqUW8JBFSbhj0d5TkWskCVVC2JQr+ltfjc3I+5dLCdrKwqyGrWF3ghe5FNxzehF7nbzDF5Uh8f9psvU6oJSMSDHndBX6u0SFjF/1HSrIy3OTWiigoxznmKyz2Jc4ikOPsNLSxHokQofmd8gQYxH69chcdE6taV7thRMKyNJD07+giU7jFnmcGKssyvMwVfZfJkuZkCaV5CwpPEpG8T4n9NSjwNaGVE6KI3KW6STxwT2+vPR0jyVJy4BV1cdGxfKaA+9Wz1nGgrPzpFM++XPlJqYziPG96USur/hZ7GgY4fZ8OjzPJrBjDpPs8V2013nlElUNKW7nzX91zzaygqPBQTdktzeUOGSkfm0/QxT8qfaGO45o4CTSuyyKRRhUdHhAchVBpjlFnd3SUBsobKuuLgkuCaStVYaHIEvCI83xMOj44LuY1JqxKGCavSwFk/zh8Z3ZmI2bZvbQCEAAIAEAVQARfACoMWEKOl9iV3+zH5nObki2qSA0hdF+yRg/yuXp8BT9AFByICvBYRBK2IB4RibrIRLLlbUfK5+nU8UBd4wqi43hM5Bb+U5O4gJZ+zJ/miLfGAak8BPBdRBMORfM7SeIAeNV53KxTNbcl4AFxQdeMTwNhz85Dk4rSOwG+Ls5gORMy4I2V158NiAU/3swYWoD3wD2+ta3ydpHtox7mnFltRPQAlWkt3FbzSi6NMUtio201yCazSG19cqT3Qwau6wFmRKnzYryqwCe2BHl6tETdhbTrwpVxEivm/X2OkHgNh9iiERDblCY2XeOD/N3Hjv6fx7v8z4hf/PTnd81UkFc/9/N8fr8bHy0+f/BOYE4lux06AvD57JLI0Mnx9AQWLamkfKgPiV7YnEMNoapZHgHUAwW5IVsszWllIPp6lCvZDHy31YUMMc8Hs+rAiqiWisc5M3veTRF71Gw+ZXIJF5VYpet98KBL2qXx8PwE+S6cOiEmj9iEwDd45Q4iyTMtRfdXicOlBbkOMMwC5Pgy6oIoqWmK74zJ3usf6YrG6uaz+3uem1bo6raDJEQwrP37t07GX2C4GeOdAr7b2KbY694IAJe9dfN6x1owu/BcaFPQTQPPUznsAX88+Uhzwz6g5P/+ulmDAhAC+ylf9SICPGmvSEM0sVi4eDSC1tYg7ErtyU8G4DTu7pMa99IKFoShDAD9SlthPkrMlVihnXJj9Bc87kshFSy58ySgV4yUW9Uw4OSiymCIsxdiACVjAhFgo9DJLLhvmfjkaoYW4uIL8DsxU2V0I5DVl2a+g32rFFIhQ33jaLyFRj5bUPZi9fjFRWVkuEKJQGa86597WG+I3U1T+wJVNQHllr6oWPHVAzkOOe0f58Lm2n5KFXhFW/SzxmkArAbMFqYXSqitaFkUf0Z/HysWJHtFymCSTNS2uxRrL9vJXeBmEju+6IWOAMk5EUkUnGhRPkUvwgp2OkmnlGEC+a5HxSUE15hcRbvwIJaLp6j/3Y3bhx8zNl81uIW+h0m+blgv7jlu9ZVo5up9YItMGcbQA0LzkfguHNWJaxaQ5sawRQuUWZbmAhV9diU7AZNqHGJsEtZ+idLF9OO9da2TxXCOIV6YNc2gwCDEl9pTfQNmqYE4Q5Bh6phfIguudf6LNT0MkGGTmTKGfstBkamjQYLB84sBBTFAs810GqHUD/1sKPFcNz62N8OFAgCYLBDk4SOIiuY72qlUaYQC4GwY9AMJN8gAYZCAHBJG5GYTbBiBgHRwQjGXGAKRs5gEoJOxtY0QijYIgIvEDYCBcZDACkHhHgRUC2vl5NXNpUKNTfVM+UXX4nYyomrd8F3+D6hzLEtl4tegwQsbHdS7c0KSjWkM/H2dXAUsWv1ZAcaeNq4uqQ5gdYESdt3W0pqPGjBjKaVV7jhtcZxNlYn/nTJCnEguomZioe80frHoIXSfVq33gRqIDy6F6T1v8DIbk4+LLUnYXfIdw9s3atWoMuNqel+qaAHGhfn3Tiaq6RqawLlXYqgX4A6/FtZuz6vAbq6JOY4BJ+1jX4Hvum0AkFATBIQQIimBQrpKIxGFHHHUMHCkhACFYiFBhwr/L8J5HQ4mBhhErTrwEiZJg4b738KGmIEqVhoyCioaOIR0TSwY2ztQ8/vc9VWfLkSvvOxX9QsK305GSOf6idfQMjIqYmFlY2dg5OLkUc38Po9rEHZlumRm+MNeIHeZEKJjairNc8pS36k4b7THqmr2qVBtW4waf68bccdMtt/2s1gN33bNPnfcWeuyhR+r96o3ZGjVo4tesxXoBbVqnSBO9qm4T/KJHn97vo3wnDjhug4mGTDLZa2+dtN8BX0UY+M7XDjrksitm2uWscxEO5vkyIqBIKApCQtEQyrtG0RODASZ/COn62MDncuV5m0yvGSkXU/kyedhPzjB/UIks5uR58N8MJe/IZObIaTO5uWH/9kSj739wmBPmfdbVebx555vmGsu4nOA49Hn6y8Z8AAAA) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Inter';font-style:normal;font-weight:600;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:600;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:600;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Inter';font-style:normal;font-weight:700;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:700;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0,U+1CD2,U+1CD5-1CD6,U+1CD8,U+1CE1,U+1CEA,U+1CED,U+1CF2,U+1CF5-1CF7,U+200C-200D,U+20B9,U+25CC,U+A8F1;}\n@font-face{font-family:'Noto Sans Bengali';font-style:normal;font-weight:700;font-display:swap;src:url(data:font/woff2;base64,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) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD;}";

  // js/exports/capture.js
  var QUALITY = {
    print: { dpi: 300, label: "Print quality (300 dpi)" },
    standard: { dpi: 150, label: "Standard (150 dpi, smaller files)" }
  };
  var DEFAULT_QUALITY = "print";
  function lib() {
    if (!window.htmlToImage) throw new Error("The image library (html-to-image) did not load. Check that the vendor folder is next to index.html.");
    return window.htmlToImage;
  }
  function pageMM(pageEl) {
    return pageEl.classList.contains("letter") ? { w: 215.9, h: 279.4 } : { w: 210, h: 297 };
  }
  function pixelSize(pageEl, dpi) {
    const mm = pageMM(pageEl);
    return { w: Math.round(mm.w / 25.4 * dpi), h: Math.round(mm.h / 25.4 * dpi) };
  }
  async function capturePage(pageEl, dpi = QUALITY[DEFAULT_QUALITY].dpi) {
    const w = pageEl.offsetWidth;
    const h = pageEl.offsetHeight;
    const target = pixelSize(pageEl, dpi);
    const raw2 = await lib().toCanvas(pageEl, {
      width: w,
      height: h,
      canvasWidth: w,
      canvasHeight: h,
      pixelRatio: target.w / w,
      backgroundColor: "#ffffff",
      fontEmbedCSS: FONT_FACE_CSS,
      cacheBust: false,
      style: { transform: "none", margin: "0", boxShadow: "none" }
    });
    if (!raw2 || !raw2.width) throw new Error("The page could not be drawn.");
    if (raw2.width === target.w && raw2.height === target.h) return raw2;
    const canvas = document.createElement("canvas");
    canvas.width = target.w;
    canvas.height = target.h;
    const g = canvas.getContext("2d");
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, target.w, target.h);
    g.drawImage(raw2, 0, 0, target.w, target.h);
    return canvas;
  }
  function canvasToBlob(canvas, type = "image/jpeg", quality = 0.93) {
    return new Promise((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error("The image could not be created.")), type, quality));
  }
  async function setJpegDpi(blob, dpi) {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const isJfif = buf[0] === 255 && buf[1] === 216 && buf[2] === 255 && buf[3] === 224 && buf[6] === 74 && buf[7] === 70 && buf[8] === 73 && buf[9] === 70 && buf[10] === 0;
    if (!isJfif) return blob;
    buf[13] = 1;
    buf[14] = dpi >> 8;
    buf[15] = dpi & 255;
    buf[16] = dpi >> 8;
    buf[17] = dpi & 255;
    return new Blob([buf], { type: "image/jpeg" });
  }

  // js/exports/pdf-export.js
  async function buildPdf(pages, { title = "", author = "", subject = "", keywords = "", lang = "en", quality = DEFAULT_QUALITY, onProgress } = {}) {
    if (!window.jspdf || !window.jspdf.jsPDF) throw new Error("The PDF library (jsPDF) did not load. Check that the vendor folder is next to index.html.");
    const { jsPDF } = window.jspdf;
    const { w: mmW, h: mmH } = pageMM(pages[0]);
    const dpi = QUALITY[quality].dpi;
    const pdf = new jsPDF({ unit: "mm", format: [mmW, mmH], orientation: "portrait", compress: true });
    pdf.setProperties({ title, author, subject, keywords, creator: "Business Document Studio" });
    if (pdf.setLanguage) pdf.setLanguage(lang === "bn" ? "bn-BD" : "en-US");
    for (let i = 0; i < pages.length; i++) {
      if (onProgress) onProgress(i + 1, pages.length);
      const canvas = await capturePage(pages[i], dpi);
      const data = canvas.toDataURL("image/jpeg", 0.92);
      if (i > 0) pdf.addPage([mmW, mmH], "portrait");
      pdf.addImage(data, "JPEG", 0, 0, mmW, mmH, `page-${i + 1}`, "NONE");
    }
    const blob = pdf.output("blob");
    if (!blob || blob.size < 1e3) throw new Error("The PDF file came out empty.");
    return blob;
  }

  // js/exports/jpg-export.js
  async function buildJpg(pageEl, { quality = DEFAULT_QUALITY } = {}) {
    const dpi = QUALITY[quality].dpi;
    return setJpegDpi(await canvasToBlob(await capturePage(pageEl, dpi), "image/jpeg", 0.95), dpi);
  }
  async function buildJpgZip(pages, baseName, { onProgress, quality = DEFAULT_QUALITY } = {}) {
    if (!window.JSZip) throw new Error("The ZIP library did not load. Check that the vendor folder is next to index.html.");
    const zip = new window.JSZip();
    for (let i = 0; i < pages.length; i++) {
      if (onProgress) onProgress(i + 1, pages.length);
      const blob = await buildJpg(pages[i], { quality });
      zip.file(`${baseName}-page-${String(i + 1).padStart(2, "0")}.jpg`, blob);
    }
    return zip.generateAsync({ type: "blob", compression: "STORE" });
  }

  // js/exports/print-export.js
  function printPages(pages) {
    let root = document.getElementById("print-root");
    if (!root) {
      root = document.createElement("div");
      root.id = "print-root";
      document.body.appendChild(root);
    }
    root.innerHTML = "";
    pages.forEach((p) => {
      const c = p.cloneNode(true);
      c.style.transform = "none";
      root.appendChild(c);
    });
    const size = pages[0]?.classList.contains("letter") ? "letter" : "A4";
    let style = document.getElementById("print-page-size");
    if (!style) {
      style = document.createElement("style");
      style.id = "print-page-size";
      document.head.appendChild(style);
    }
    style.textContent = `@media print { @page { size: ${size}; margin: 0; } }`;
    document.body.classList.add("printing");
    const done = () => {
      document.body.classList.remove("printing");
      root.innerHTML = "";
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
    setTimeout(done, 1500);
  }

  // js/exports/export-dialog.js
  function exportBaseName(doc) {
    const name = (doc.snapshot?.client || doc.client || {}).name || "";
    const latin = name.replace(/[^\x20-\x7E]/g, "").trim();
    const client = latin.length >= 2 ? latin : doc.clientId || "";
    return safeFileName(doc.number || "DRAFT", client);
  }
  function stage() {
    let s = document.getElementById("doc-export-stage");
    if (!s) {
      s = document.createElement("div");
      s.id = "doc-export-stage";
      s.className = "doc-export-stage";
      document.body.appendChild(s);
    }
    return s;
  }
  async function openExportDialog(doc) {
    const ctx = await renderContext(doc);
    const host = stage();
    const pages = await renderPages(doc, ctx, host);
    const base = exportBaseName(doc);
    const canPrint = !window.BDS_PREVIEW;
    let current2 = 0;
    let quality = localStorage.getItem("bds.exportQuality") in QUALITY ? localStorage.getItem("bds.exportQuality") : DEFAULT_QUALITY;
    const backdrop = toNode(html`<div class="modal-backdrop" role="presentation">
    <div class="modal modal-lg" role="dialog" aria-modal="true" aria-labelledby="exp-title" style="width:min(980px,100%)">
      <div class="modal-head"><h2 id="exp-title">Export ${doc.number || "draft"}</h2>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-act="close" aria-label="Close">${icon("x")}</button></div>
      <div class="modal-body export-body">
        <div><div class="doc-preview" id="exp-pages" style="max-height:62vh;overflow:auto"></div></div>
        <div class="stack" style="gap:10px">
          <div class="small muted">${pages.length} page${pages.length > 1 ? "s" : ""} · ${pages[0].classList.contains("letter") ? "Letter" : "A4"} · file name <strong>${base}</strong></div>
          <label class="field"><span class="field-label">Resolution</span>
            <select class="input" name="exp-quality">${Object.entries(QUALITY).map(([k, q]) => html`<option value="${k}" ${k === quality ? raw("selected") : ""}>${q.label}</option>`)}</select>
            <span class="hint small muted" data-px></span></label>
          <button type="button" class="btn btn-primary" data-act="pdf">${icon("download")} Download PDF</button>
          <button type="button" class="btn" data-act="jpg">${icon("download")} Download JPG${pages.length > 1 ? html` (page <span data-cur>1</span>)` : ""}</button>
          ${pages.length > 1 ? html`<button type="button" class="btn" data-act="zip">${icon("download")} Export all pages (ZIP of JPGs)</button>` : ""}
          ${canPrint ? html`<button type="button" class="btn" data-act="print">${icon("file")} Print / Save as PDF (selectable text)</button>` : ""}
          <button type="button" class="btn btn-ghost" data-act="close">Cancel</button>
          <div class="small muted" id="exp-status" role="status" aria-live="polite" style="min-height:20px"></div>
          <div class="hint small muted">The PDF and JPGs are drawn on a white background with the document fonts built in, one image per page. Click a page to choose it for JPG.</div>
          ${canPrint ? "" : html`<div class="hint small muted">Printing is not available inside this preview window.</div>`}
        </div>
      </div>
    </div></div>`);
    document.body.appendChild(backdrop);
    const list2 = backdrop.querySelector("#exp-pages");
    const drawThumbs = () => {
      list2.innerHTML = "";
      pages.forEach((p, i) => {
        const c = p.cloneNode(true);
        const w = 420, scale = w / p.offsetWidth;
        const holder = document.createElement("div");
        holder.className = "page-holder";
        holder.style.cssText = `width:${w}px;height:${Math.round(p.offsetHeight * scale)}px;cursor:pointer;outline:${i === current2 ? "3px solid var(--c-primary)" : "none"};outline-offset:3px`;
        c.style.transform = `scale(${scale})`;
        holder.appendChild(c);
        holder.title = `Page ${i + 1}`;
        holder.addEventListener("click", () => {
          current2 = i;
          const s = backdrop.querySelector("[data-cur]");
          if (s) s.textContent = String(i + 1);
          drawThumbs();
        });
        list2.appendChild(holder);
      });
    };
    drawThumbs();
    const status = backdrop.querySelector("#exp-status");
    const qSel = backdrop.querySelector("[name=exp-quality]");
    const showPx = () => {
      const px = pixelSize(pages[0], QUALITY[quality].dpi);
      backdrop.querySelector("[data-px]").textContent = `Each page: ${px.w} \xD7 ${px.h} pixels`;
    };
    showPx();
    qSel.addEventListener("change", () => {
      quality = qSel.value;
      try {
        localStorage.setItem("bds.exportQuality", quality);
      } catch (_) {
      }
      showPx();
    });
    const buttons = () => backdrop.querySelectorAll("[data-act]:not([data-act=close])");
    const close = () => {
      backdrop.remove();
      host.innerHTML = "";
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("hashchange", close);
    };
    window.addEventListener("hashchange", close);
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey, true);
    async function run2(label, fn) {
      buttons().forEach((b) => {
        b.disabled = true;
      });
      status.textContent = `${label}\u2026`;
      try {
        const msg = await fn();
        status.textContent = msg || "";
      } catch (e) {
        console.error(e);
        status.textContent = "";
        toast(`Export failed: ${e.message}`, "error");
      } finally {
        buttons().forEach((b) => {
          b.disabled = false;
        });
      }
    }
    backdrop.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-act]");
      if (!b) {
        if (e.target === backdrop) close();
        return;
      }
      const act = b.dataset.act;
      if (act === "close") close();
      if (act === "pdf") {
        run2("Creating PDF", async () => {
          const blob = await buildPdf(pages, {
            title: `${doc.number || ""} ${doc.projectTitle || ""}`.trim(),
            author: ctx.profile?.fullName || "",
            subject: `${doc.type[0].toUpperCase()}${doc.type.slice(1)} for ${(ctx.client || doc.client || {}).name || "client"}`,
            keywords: [doc.number, doc.type, doc.currency].filter(Boolean).join(", "),
            lang: doc.language,
            quality,
            onProgress: (n, t2) => {
              status.textContent = `Drawing page ${n} of ${t2}\u2026`;
            }
          });
          const ok = await downloadBlob(blob, `${base}.pdf`);
          if (!ok) return "Download cancelled.";
          await logAudit("export.pdf", { label: `${doc.number} exported as PDF`, ref: doc.id });
          toast(`PDF ready: ${base}.pdf (${Math.round(blob.size / 1024)} KB)`);
          return `Saved ${base}.pdf`;
        });
      }
      if (act === "jpg") {
        run2("Creating JPG", async () => {
          const name = pages.length > 1 ? `${base}-page-${current2 + 1}.jpg` : `${base}.jpg`;
          const blob = await buildJpg(pages[current2], { quality });
          const ok = await downloadBlob(blob, name);
          if (!ok) return "Download cancelled.";
          await logAudit("export.jpg", { label: `${doc.number} exported as JPG`, ref: doc.id });
          toast(`JPG ready: ${name}`);
          return `Saved ${name}`;
        });
      }
      if (act === "zip") {
        run2("Creating images", async () => {
          const blob = await buildJpgZip(pages, base, { quality, onProgress: (n, t2) => {
            status.textContent = `Drawing page ${n} of ${t2}\u2026`;
          } });
          const ok = await downloadBlob(blob, `${base}-pages.zip`);
          if (!ok) return "Download cancelled.";
          toast(`ZIP ready: ${base}-pages.zip (${pages.length} JPGs)`);
          return `Saved ${base}-pages.zip`;
        });
      }
      if (act === "print") printPages(pages);
    });
  }

  // js/modules/document-editor.js
  var AUTOSAVE_MS = 1200;
  var PREVIEW_MS = 250;
  function hasContent(doc) {
    return !!(doc.clientId || doc.projectTitle?.trim() || (doc.items || []).some((i) => i.name?.trim() || i.unitPrice));
  }
  function setPath(obj, path, value) {
    const keys = path.split(".");
    let o = obj;
    keys.slice(0, -1).forEach((k) => {
      if (!o[k] || typeof o[k] !== "object") o[k] = {};
      o = o[k];
    });
    o[keys[keys.length - 1]] = value;
  }
  var TYPES = {
    quotation: {
      label: "Quotation",
      route: "quotations",
      plural: "Quotations",
      create: newQuotation,
      termsFor: (lang) => lastTerms(lang),
      dateField: { name: "validUntil", label: "Valid until", error: "The validity date is before the issue date." },
      projectFields: [["overview", "Project overview", 3], ["scope", "Project scope", 3], ["deliverables", "Deliverables", 3]],
      termFields: [
        ["project.timeline", "Project timeline", 2],
        ["project.milestones", "Milestones", 2],
        ["terms.paymentTerms", "Payment terms", 2],
        ["terms.advancePayment", "Advance payment", 2],
        ["terms.deliveryTimeline", "Delivery timeline", 2],
        ["terms.revisionPolicy", "Revision policy", 2],
        ["terms.terms", "Terms & conditions", 3, "span-2"],
        ["terms.notes", "Notes", 2, "span-2"]
      ],
      termsTitle: "Timeline &amp; terms",
      status: (doc) => quotationStatus(doc)
    },
    invoice: {
      label: "Invoice",
      route: "invoices",
      plural: "Invoices",
      create: newInvoice,
      termsFor: (lang) => lastInvoiceTerms(lang),
      dateField: { name: "dueDate", label: "Due date", error: "The due date is before the issue date." },
      projectFields: [["overview", "Project summary (optional)", 2]],
      termFields: [["terms.paymentTerms", "Payment terms", 2, "span-2"], ["terms.terms", "Terms & conditions", 3, "span-2"], ["terms.notes", "Notes", 2, "span-2"]],
      termsTitle: "Terms &amp; notes",
      status: (doc, payments) => invoiceStatus(doc, payments)
    }
  };
  function measureHost2() {
    let h = document.getElementById("doc-live-measure");
    if (!h) {
      h = document.createElement("div");
      h.id = "doc-live-measure";
      h.className = "doc-measure";
      document.body.appendChild(h);
    }
    return h;
  }
  async function renderEditor(view, params, type = "quotation") {
    const cfg = TYPES[type];
    const lower = cfg.label.toLowerCase();
    let doc;
    const isNew = params.id === "new";
    if (isNew) {
      doc = await cfg.create({ clientId: params.query?.client || null });
    } else {
      doc = await getDocument(params.id);
      if (!doc || doc.type !== type) {
        mount(view, html`<div class="alert alert-error">${icon("alert")} This ${lower} was not found. It may have been deleted.</div>
        <p style="margin-top:16px"><a class="btn" href="#/${cfg.route}">Back to ${cfg.plural.toLowerCase()}</a></p>`);
        return;
      }
    }
    const [clients, services, allMethods] = await Promise.all([listClients({ includeArchived: true }), listServices({ includeArchived: true }), getPaymentMethods()]);
    if (doc.status === "draft" && doc.clientId) {
      const c = clients.find((x) => x.id === doc.clientId) || await getClient(doc.clientId);
      if (c) doc.client = clientSnapshot(c);
      if (c && isNew && c.preferredLanguage && c.preferredLanguage !== doc.language) {
        doc.language = c.preferredLanguage;
        doc.terms = await cfg.termsFor(doc.language);
      }
    }
    const readOnly = doc.status !== "draft";
    let saved = !isNew;
    let dirty = false;
    let saving = null;
    let lastSavedAt = doc.updatedAt;
    const methods = allMethods.filter((m) => m.enabled || (doc.paymentMethodIds || []).includes(m.id));
    const payments = type === "invoice" && !isNew ? (await paymentsForInvoice(doc.id)).filter((p) => !p.reversed) : [];
    const st = cfg.status(doc, payments);
    const title = doc.number ? doc.number : `New ${lower}`;
    const lastRevision = [...doc.history || []].reverse().find((h) => h.action === "revised");
    let lockNote = "";
    if (readOnly && type === "quotation") {
      lockNote = st === "converted" ? html`This quotation was converted to invoice <strong>${doc.convertedInvoiceNumber || ""}</strong>. It is locked so the record stays accurate.` : html`This quotation is <strong>${STATUS_LABEL[st].toLowerCase()}</strong>, so it is locked and shows the details frozen when it was sent. Choose <strong>Reopen as draft</strong> to make changes.`;
    } else if (readOnly && type === "invoice") {
      lockNote = st === "cancelled" ? html`This invoice was cancelled${doc.cancelReason ? html`: <em>${doc.cancelReason}</em>` : ""}. It stays in your history and its number is not reused.` : html`This invoice is issued, so its details are locked. Record payments below. To change the invoice itself, choose <strong>Revise</strong> and give a reason.`;
    }
    mount(view, html`
    <div class="editor-page">
      <div class="page-head editor-head">
        <div>
          <a class="back-link" href="#/${cfg.route}">${icon("chevronLeft")} ${cfg.plural}</a>
          <h1 class="row" style="gap:10px;align-items:center"><span id="q-title">${title}</span> ${badge(STATUS_LABEL[st], STATUS_TONE[st])}</h1>
          <p class="save-state" id="save-state" role="status" aria-live="polite"></p>
        </div>
        <div class="page-actions" id="q-actions"></div>
      </div>

      ${readOnly ? html`<div class="alert ${st === "converted" || st === "paid" ? "alert-success" : ""}" style="margin-bottom:16px">${icon(st === "converted" || st === "paid" ? "checkCircle" : "lock")}<div>${lockNote}</div></div>` : ""}
      ${!readOnly && type === "invoice" && lastRevision ? html`<div class="alert alert-warning" style="margin-bottom:16px">${icon("edit")}<div>Revision ${doc.revision || 1} of ${doc.number}: <em>${lastRevision.note}</em>. Make your changes, then choose <strong>Re-issue invoice</strong>. Payments already recorded stay linked.</div></div>` : ""}
      ${type === "invoice" && doc.quotationNumber ? html`<p class="small muted" style="margin:-8px 0 14px">Created from quotation <a href="#/quotations/${doc.quotationId}">${doc.quotationNumber}</a>.</p>` : ""}

      ${type === "invoice" && (doc.issuedAt || doc.status !== "draft") && !isNew ? html`<div id="pay-panel" style="margin-bottom:20px"></div>` : ""}
      <div class="editor-switch" role="tablist" aria-label="Editor view">
        <button type="button" role="tab" class="active" aria-selected="true" data-view="form">${icon("edit")} Form</button>
        <button type="button" role="tab" aria-selected="false" data-view="preview">${icon("file")} Preview</button>
      </div>

      <div class="editor" id="editor">
        <form class="editor-form" id="q-form" novalidate autocomplete="off">
          <fieldset ${readOnly ? raw("disabled") : ""} class="editor-fieldset">
          <section class="card card-pad form-section">
            <h3>Client &amp; language</h3>
            <div class="form-grid">
              <div class="field span-2"><label>Client<span class="req" aria-hidden="true">*</span></label><div id="client-picker"></div>
                <div class="hint" id="client-summary"></div><div class="error-text" role="alert" id="client-error"></div></div>
              ${segmented({ name: "language", label: "Document language", value: doc.language, options: { en: "English", bn: "\u09AC\u09BE\u0982\u09B2\u09BE" } })}
              ${selectField({ name: "currency", label: "Currency", value: doc.currency, options: Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} (${c.symbol}) ${c.name}` })) })}
              <div class="span-2 ${doc.language === "bn" ? "" : "hidden"}" id="bn-numerals-wrap">
                ${segmented({ name: "bnNumerals", label: "Numerals in the Bangla document", value: doc.bnNumerals || "bn", options: { bn: "\u09AC\u09BE\u0982\u09B2\u09BE (\u09E7\u09E8\u09E9)", en: "English (123)" } })}
              </div>
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>${cfg.label} details</h3>
            <div class="form-grid">
              <div class="field"><label>${cfg.label} number</label><div class="input input-static" id="q-number">${doc.number || "Assigned when first saved"}</div></div>
              ${textField({ name: "projectTitle", label: "Project title", value: doc.projectTitle, placeholder: "e.g. Brand launch video package" })}
              ${textField({ name: "issueDate", label: "Issue date", type: "date", value: doc.issueDate, required: true })}
              ${textField({ name: cfg.dateField.name, label: cfg.dateField.label, type: "date", value: doc[cfg.dateField.name], required: true })}
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>Project</h3>
            <p class="section-desc">Optional. Empty sections are left out of the document. Start a line with “- ” for a bullet point.</p>
            <div class="form-grid">
              ${cfg.projectFields.map(([k, label, rows]) => textArea({ name: `project.${k}`, label, value: doc.project?.[k], rows, cls: "span-2" }))}
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>Services &amp; pricing</h3>
            <p class="section-desc">Pick from your service library or type a custom item. Changing a line here never changes the library.</p>
            <div id="line-items"></div>
          </section>

          <section class="card card-pad form-section">
            <h3>Discount, VAT &amp; total</h3>
            <div class="form-grid">
              <div class="field"><label for="q-disc">Discount on the whole ${lower}</label><div class="input-group">
                <input class="input" id="q-disc" name="discount.value" type="number" min="0" step="any" inputmode="decimal" placeholder="0"
                  value="${doc.discount?.value ? doc.discount.type === "fixed" ? fromMinor(doc.discount.value) : doc.discount.value : ""}">
                <select class="input li-dtype" name="discount.type" aria-label="Discount type">
                  <option value="percent" ${doc.discount?.type !== "fixed" ? raw("selected") : ""}>%</option>
                  <option value="fixed" ${doc.discount?.type === "fixed" ? raw("selected") : ""}>Fixed</option></select>
              </div><div class="error-text" role="alert"></div></div>
              <div class="field"><span class="field-label">VAT / tax</span>
                <label class="switch"><input type="checkbox" name="tax.enabled" ${doc.tax?.enabled ? raw("checked") : ""}><span class="track"></span><span>Add VAT or tax</span></label></div>
              <div class="field tax-field ${doc.tax?.enabled ? "" : "hidden"}"><label for="q-taxrate">Rate</label><div class="input-group">
                <input class="input" id="q-taxrate" name="tax.rate" type="number" min="0" max="100" step="any" inputmode="decimal" value="${doc.tax?.rate ?? 15}"><span class="addon">%</span></div></div>
              ${textField({ name: "tax.label", label: "Label on the document", value: doc.tax?.label, placeholder: "VAT", cls: "tax-field" + (doc.tax?.enabled ? "" : " hidden") })}
            </div>
            <div class="totals-box" id="totals-box"></div>
          </section>

          <section class="card card-pad form-section">
            <h3>${raw(cfg.termsTitle)}</h3>
            <p class="section-desc">New ${lower}s start with the terms from your last ${lower} in the same language.</p>
            <div class="form-grid">
              ${cfg.termFields.map(([name, label, rows, cls]) => textArea({ name, label, value: name.split(".").reduce((o, k) => o ? o[k] : "", doc), rows, cls }))}
            </div>
          </section>

          <section class="card card-pad form-section">
            <h3>Payment methods shown</h3>
            ${methods.length ? html`<div class="pm-checks">${methods.map((m) => html`<label class="check pm-check">
                <input type="checkbox" name="pm" value="${m.id}" ${(doc.paymentMethodIds || []).includes(m.id) ? raw("checked") : ""}>
                <span><strong>${m.label || m.type}</strong><span class="small muted"> ${methodSummary(m)}</span></span></label>`)}</div>` : html`<p class="muted">No payment methods yet. <a href="#/settings/payments">Add them in Settings</a>.</p>`}
          </section>
          </fieldset>
        </form>

        <aside class="editor-preview" aria-label="Live document preview">
          <div class="preview-sticky">
            <div class="preview-head"><span><strong>Live preview</strong> <span class="muted" id="pv-info"></span></span>
              <button type="button" class="btn btn-sm btn-soft" data-act="export">${icon("download")} PDF / JPG</button></div>
            <div class="doc-preview" id="live-preview"><div class="muted small">Preparing preview…</div></div>
          </div>
        </aside>
      </div>
    </div>`);
    const form = view.querySelector("#q-form");
    const editorEl = view.querySelector("#editor");
    const pv = view.querySelector("#live-preview");
    const saveState = view.querySelector("#save-state");
    function showSaveState() {
      if (readOnly) {
        saveState.textContent = `Last changed ${timeAgo(doc.updatedAt)}`;
        return;
      }
      if (saving) saveState.innerHTML = `${icon("refresh").value} Saving\u2026`;
      else if (dirty && !hasContent(doc)) saveState.textContent = "Not saved yet. Add a client or an item and it saves automatically.";
      else if (dirty) saveState.textContent = "Unsaved changes\u2026";
      else if (saved) saveState.innerHTML = `${icon("check").value} Draft saved ${esc(timeAgo(lastSavedAt))}`;
      else saveState.textContent = "Not saved yet. Add a client or an item and it saves automatically.";
    }
    async function save({ force = false, quiet = true } = {}) {
      if (readOnly) return true;
      if (saving) await saving;
      if (!dirty && saved && !force) return true;
      if (!force && !hasContent(doc)) return false;
      saving = (async () => {
        const first = !doc.number;
        await saveDocument(doc);
        if (first) {
          await logAudit(`${type}.create`, { label: `${cfg.label} ${doc.number} created${doc.client?.name ? " for " + doc.client.name : ""}`, ref: doc.id });
          view.querySelector("#q-number").textContent = doc.number;
          view.querySelector("#q-title").textContent = doc.number;
          replacePath(`/${cfg.route}/${doc.id}`);
        }
        saved = true;
        dirty = false;
        lastSavedAt = doc.updatedAt;
      })();
      try {
        await saving;
        if (!quiet) toast(`Draft ${doc.number} saved.`);
        return true;
      } catch (e) {
        console.error(e);
        toast("Could not save: " + e.message, "error");
        return false;
      } finally {
        saving = null;
        showSaveState();
      }
    }
    const autoSave = debounce(() => save(), AUTOSAVE_MS);
    let drawSeq = 0;
    async function drawPreview() {
      const seq = ++drawSeq;
      const ctx = await renderContext(doc);
      if (seq !== drawSeq) return;
      const pages = await renderPages(doc, ctx, measureHost2());
      if (seq !== drawSeq || !pv.isConnected) return;
      const width = Math.max(260, Math.min(pv.clientWidth - 32, 720));
      showScaled(pv, pages, width);
      view.querySelector("#pv-info").textContent = `\xB7 ${pages.length} page${pages.length > 1 ? "s" : ""} \xB7 A4`;
    }
    const schedulePreview = debounce(() => {
      if (pv.offsetParent !== null) drawPreview();
    }, PREVIEW_MS);
    function drawTotals() {
      const tt = documentTotals(doc);
      const m = (v) => esc(formatMoney(v, { currency: doc.currency }));
      view.querySelector("#totals-box").innerHTML = `
      <div><span>Subtotal</span><span class="num">${m(tt.subtotal)}</span></div>
      ${tt.lineDiscounts ? `<div><span>Line discounts</span><span class="num">\u2212 ${m(tt.lineDiscounts)}</span></div>` : ""}
      ${tt.docDiscount ? `<div><span>${cfg.label} discount${doc.discount?.type === "percent" ? ` (${esc(doc.discount.value)}%)` : ""}</span><span class="num">\u2212 ${m(tt.docDiscount)}</span></div>` : ""}
      ${tt.taxRate ? `<div><span>${esc(doc.tax.label || "VAT")} (${esc(tt.taxRate)}%)</span><span class="num">${m(tt.tax)}</span></div>` : ""}
      <div class="grand"><span>Grand total</span><span class="num">${m(tt.total)}</span></div>`;
    }
    function changed() {
      if (readOnly) return;
      dirty = true;
      drawTotals();
      schedulePreview();
      showSaveState();
      autoSave();
    }
    const clientItems = () => clients.filter((c) => !c.archived || c.id === doc.clientId).map((c) => ({
      value: c.id,
      label: c.name,
      sub: [c.contactPerson, c.phone, c.id].filter(Boolean).join(" \xB7 "),
      search: `${c.name} ${c.contactPerson} ${c.email} ${c.phone} ${c.id}`
    }));
    const drawClientSummary = () => {
      const c = doc.client;
      view.querySelector("#client-summary").textContent = c ? [c.contactPerson, c.email, c.phone, c.address].filter(Boolean).join(" \xB7 ") : "";
    };
    async function chooseClient(c) {
      doc.clientId = c.id;
      doc.client = clientSnapshot(c);
      view.querySelector("#client-error").textContent = "";
      drawClientSummary();
      if (!saved && c.preferredLanguage && c.preferredLanguage !== doc.language && !(doc.items || []).some((i) => i.name)) {
        const r = form.querySelector(`input[name=language][value=${c.preferredLanguage}]`);
        if (r) {
          r.checked = true;
          setLanguage(c.preferredLanguage);
        }
      }
      changed();
    }
    if (!readOnly) {
      const picker = createCombobox(view.querySelector("#client-picker"), {
        items: clientItems(),
        value: doc.clientId,
        placeholder: "Search clients by name, phone or ID\u2026",
        onSelect: (sel) => {
          const c = clients.find((x) => x.id === sel.value);
          if (c) chooseClient(c);
        },
        action: {
          label: "Add new client",
          onClick: async (typed) => {
            const c = await openClientForm(null, typed ? { name: typed } : {});
            if (!c) return;
            if (!clients.find((x) => x.id === c.id)) clients.push(c);
            picker.setItems(clientItems());
            picker.setValue(c.id);
            chooseClient(c);
          }
        }
      });
    } else {
      view.querySelector("#client-picker").innerHTML = `<div class="input input-static">${esc(doc.client?.name || "\u2014")}</div>`;
    }
    drawClientSummary();
    const lineItems = mountLineItems(view.querySelector("#line-items"), {
      items: doc.items,
      services,
      readOnly,
      getLang: () => doc.language,
      getCurrency: () => doc.currency,
      onChange: (items) => {
        doc.items = items;
        changed();
      },
      onAddService: () => openServiceForm(null)
    });
    let autoTerms = isNew ? JSON.stringify(doc.terms) : null;
    async function setLanguage(lang) {
      const old = doc.language;
      if (old === lang) return;
      doc.language = lang;
      setLastLanguage(lang);
      view.querySelector("#bn-numerals-wrap").classList.toggle("hidden", lang !== "bn");
      lineItems.relabel(old, lang);
      if (autoTerms && JSON.stringify(doc.terms) === autoTerms) {
        doc.terms = await cfg.termsFor(lang);
        autoTerms = JSON.stringify(doc.terms);
        Object.entries(doc.terms).forEach(([k, v]) => {
          const f = form.querySelector(`[name="terms.${k}"]`);
          if (f) f.value = v || "";
        });
        changed();
      }
    }
    function readField(el2) {
      const name = el2.name;
      if (!name) return;
      if (name === "language") {
        if (el2.checked) setLanguage(el2.value);
      } else if (name === "pm") doc.paymentMethodIds = [...form.querySelectorAll("input[name=pm]:checked")].map((x) => x.value);
      else if (name === "tax.enabled") {
        doc.tax = { ...doc.tax || {}, enabled: el2.checked };
        view.querySelectorAll(".tax-field").forEach((f) => f.classList.toggle("hidden", !el2.checked));
      } else if (name === "tax.rate") doc.tax = { ...doc.tax || {}, rate: Math.min(Math.max(Number(el2.value) || 0, 0), 100) };
      else if (name === "discount.value" || name === "discount.type") {
        const type2 = form.querySelector('[name="discount.type"]').value;
        const v = form.querySelector('[name="discount.value"]').value;
        doc.discount = { type: type2, value: !v || Number(v) <= 0 ? 0 : type2 === "fixed" ? toMinor(v) : Math.min(Number(v), 100) };
      } else if (name === "bnNumerals") {
        if (el2.checked) doc.bnNumerals = el2.value;
      } else if (name === "currency") {
        doc.currency = el2.value;
        lineItems.refreshTotals();
      } else if (name === "issueDate" || name === cfg.dateField.name) {
        setPath(doc, name, el2.value);
        const dn = cfg.dateField.name;
        const err = form.querySelector(`[name=${dn}]`).closest(".field").querySelector(".error-text");
        err.textContent = doc[dn] && doc.issueDate && doc[dn] < doc.issueDate ? cfg.dateField.error : "";
      } else if (name.includes(".") || name === "projectTitle") setPath(doc, name, el2.value);
      else return;
      changed();
    }
    form.addEventListener("input", (e) => {
      if (!e.target.closest("#line-items") && !e.target.closest("#client-picker")) readField(e.target);
    });
    form.addEventListener("change", (e) => {
      const t2 = e.target;
      if (t2.closest("#line-items") || t2.closest("#client-picker")) return;
      if (t2.type === "radio" || t2.type === "checkbox" || t2.tagName === "SELECT") readField(t2);
    });
    form.addEventListener("submit", (e) => e.preventDefault());
    function validateForSending() {
      const problems = [];
      if (!doc.client?.name) {
        problems.push("Choose a client.");
        view.querySelector("#client-error").textContent = "Choose or add a client before sending.";
      }
      const items = (doc.items || []).filter((i) => i.name?.trim());
      if (!items.length) problems.push("Add at least one service with a name.");
      if (items.some((i) => !i.unitPrice)) problems.push("Every service needs a unit price.");
      if (documentTotals(doc).total <= 0) problems.push("The total must be more than zero.");
      if (doc[cfg.dateField.name] < doc.issueDate) problems.push(cfg.dateField.error);
      return problems;
    }
    const notReady = (problems, what = "Not ready to send yet") => modal({ title: what, body: html`<ul style="margin:0;padding-left:18px">${problems.map((p) => html`<li>${p}</li>`)}</ul>`, actions: [{ label: "OK", value: true, kind: "primary" }] });
    const reload = () => navigate(`/${cfg.route}/${doc.id}`);
    const askReason = async (title2, message, confirmLabel, danger = false) => {
      let reason = null;
      await modal({
        title: title2,
        body: html`<div class="stack" style="gap:12px"><p style="margin:0">${message}</p>
        <div class="field"><label for="reason-in">Reason<span class="req" aria-hidden="true">*</span></label><textarea class="input" id="reason-in" rows="2"></textarea><div class="error-text" role="alert"></div></div></div>`,
        actions: [{ label: "Cancel", value: null }, { label: confirmLabel, value: "ok", kind: danger ? "danger" : "primary" }],
        onAction: (v, m) => {
          if (v !== "ok") return true;
          const val = m.querySelector("#reason-in").value.trim();
          if (!val) {
            m.querySelector(".error-text").textContent = "Please give a reason. It is kept in the history.";
            return false;
          }
          reason = val;
          return true;
        }
      });
      return reason;
    };
    const ACTIONS = {
      async save() {
        if (!hasContent(doc)) {
          toast("Add a client or at least one item first.", "warning");
          return;
        }
        dirty = true;
        await save({ force: true, quiet: false });
      },
      async export() {
        if (!readOnly) {
          if (!hasContent(doc)) {
            toast("Add a client or at least one item before exporting.", "warning");
            return;
          }
          if (!await save({ force: true })) return;
        }
        await openExportDialog(doc);
      },
      async duplicate() {
        await save();
        const copy = await duplicateDocument(doc);
        toast(`Copy created as ${copy.number}.`);
        navigate(`/${cfg.route}/${copy.id}`);
      },
      async sent() {
        if (type === "invoice") {
          const ok2 = await confirmDialog({ title: "Mark as sent?", message: "Use this once you have sent the invoice to the client. The status changes from Unpaid to Sent.", confirmLabel: "Mark as sent" });
          if (!ok2) return;
          await markInvoiceSent(doc);
          toast(`${doc.number} marked as sent.`);
          reload();
          return;
        }
        const problems = validateForSending();
        if (problems.length) {
          await modal({ title: "Not ready to send yet", body: html`<ul style="margin:0;padding-left:18px">${problems.map((p) => html`<li>${p}</li>`)}</ul>`, actions: [{ label: "OK", value: true, kind: "primary" }] });
          return;
        }
        const ok = await confirmDialog({ title: "Mark as sent?", message: "The quotation will be locked and its client, prices, design and payment details frozen, so it always matches what you sent. You can reopen it later if you need to change it.", confirmLabel: "Mark as sent" });
        if (!ok) return;
        dirty = false;
        await save({ force: true });
        await markQuotationSent(doc);
        toast(`${doc.number} marked as sent.`);
        reload();
      },
      async approve() {
        const ok = await confirmDialog({ title: "Mark as approved?", message: "Use this when the client accepts the quotation. You can then convert it to an invoice.", confirmLabel: "Approve" });
        if (!ok) return;
        await setQuotationDecision(doc, "approved");
        toast(`${doc.number} approved.`);
        reload();
      },
      async reject() {
        const ok = await confirmDialog({ title: "Mark as rejected?", message: "The quotation stays in your history as rejected.", confirmLabel: "Reject", danger: true });
        if (!ok) return;
        await setQuotationDecision(doc, "rejected");
        toast(`${doc.number} marked as rejected.`);
        reload();
      },
      async reopen() {
        const ok = await confirmDialog({ title: "Reopen as draft?", message: "The quotation becomes editable again and keeps its number. Send it again when you are done.", confirmLabel: "Reopen" });
        if (!ok) return;
        await reopenQuotation(doc);
        toast(`${doc.number} is a draft again.`);
        reload();
      },
      async convert() {
        const ok = await confirmDialog({ title: "Convert to invoice?", message: "A draft invoice is created with the same client, services, quantities, prices, discounts and VAT. The quotation is marked Converted and linked to it.", confirmLabel: "Create invoice" });
        if (!ok) return;
        const inv = await convertToInvoice(doc);
        toast(`Invoice ${inv.number} created from ${doc.number}.`);
        navigate(`/invoices/${inv.id}`);
      },
      async openInvoice() {
        navigate(`/invoices/${doc.convertedInvoiceId}`);
      },
      async issue() {
        if (!hasContent(doc)) {
          toast("Add a client and at least one item first.", "warning");
          return;
        }
        dirty = true;
        if (!await save({ force: true })) return;
        const problems = await invoiceIssueProblems(doc);
        if (problems.length) {
          if (!doc.client?.name) view.querySelector("#client-error").textContent = "Choose or add a client.";
          await notReady(problems, "Not ready to issue yet");
          return;
        }
        const again = !!doc.issuedAt;
        const ok = await confirmDialog({ title: again ? "Re-issue invoice?" : "Issue invoice?", message: again ? "The revised invoice is locked again with the same number. Payments already recorded stay linked to it." : "The invoice is locked and its client, prices, design and payment details are frozen. You can then record payments against it. To change it later, use Revise.", confirmLabel: again ? "Re-issue" : "Issue invoice" });
        if (!ok) return;
        await issueInvoice(doc);
        toast(`${doc.number} ${again ? "re-issued" : "issued"}.`);
        reload();
      },
      async revise() {
        const reason = await askReason("Revise invoice?", `${doc.number} opens for editing with the same number. The reason is kept in its history. Recorded payments and receipts stay as they are.`, "Revise");
        if (!reason) return;
        await reviseInvoice(doc, reason);
        toast(`${doc.number} is open for revision.`);
        reload();
      },
      async cancel() {
        if (payments.length) {
          await notReady(["This invoice has payments. Reverse them first (with a reason), then cancel the invoice."], "Cannot cancel yet");
          return;
        }
        const reason = await askReason("Cancel invoice?", `${doc.number} stays in your history marked Cancelled, and its number is not reused.`, "Cancel invoice", true);
        if (!reason) return;
        await cancelInvoice(doc, reason);
        toast(`${doc.number} cancelled.`);
        reload();
      },
      async pay() {
        if (panel) panel.recordPayment();
      },
      async delete() {
        const ok = await confirmDialog({ title: "Delete this draft?", message: doc.number ? `${doc.number} will be deleted. Its number is not reused, so your numbering stays traceable.` : "This unsaved draft will be discarded.", confirmLabel: "Delete draft", danger: true });
        if (!ok) return;
        dirty = false;
        if (saved) await deleteDraft(doc);
        toast("Draft deleted.");
        navigate(`/${cfg.route}`);
      }
    };
    function drawActions() {
      const b = (act, label, ic, kind = "") => `<button type="button" class="btn ${kind}" data-act="${act}">${ic ? icon(ic).value : ""}<span>${label}</span></button>`;
      let out = "";
      if (type === "quotation") {
        if (doc.status === "draft") {
          out = b("delete", "Delete", "trash", "btn-ghost") + b("duplicate", "Duplicate", null, "btn-ghost hide-sm") + b("save", "Save draft", "check") + b("export", "Preview &amp; export", "download") + b("sent", "Mark as sent", "arrowRight", "btn-primary");
        } else {
          if (["sent", "expired"].includes(st)) out += b("reject", "Reject", "x", "btn-ghost") + b("approve", "Approve", "checkCircle", "btn-soft");
          if (st !== "converted") out += b("reopen", "Reopen as draft", "edit", "btn-ghost");
          out += b("duplicate", "Duplicate", null, "btn-ghost") + b("export", "Export PDF / JPG", "download", st === "approved" ? "" : "btn-primary");
          if (st === "approved") out += b("convert", "Convert to invoice", "invoice", "btn-primary");
          if (st === "converted" && doc.convertedInvoiceId) out += b("openInvoice", "Open invoice", "invoice", "btn-primary");
        }
      } else if (doc.status === "draft") {
        out = (doc.issuedAt ? "" : b("delete", "Delete", "trash", "btn-ghost")) + b("duplicate", "Duplicate", null, "btn-ghost hide-sm") + b("save", "Save draft", "check") + b("export", "Preview &amp; export", "download") + b("issue", doc.issuedAt ? "Re-issue invoice" : "Issue invoice", "checkCircle", "btn-primary");
      } else if (doc.status === "cancelled") {
        out = b("duplicate", "Duplicate", null, "btn-ghost") + b("export", "Export PDF / JPG", "download", "btn-primary");
      } else {
        if (!payments.length) out += b("cancel", "Cancel", "x", "btn-ghost");
        out += b("revise", "Revise", "edit", "btn-ghost") + b("duplicate", "Duplicate", null, "btn-ghost hide-sm");
        if (doc.status === "unpaid") out += b("sent", "Mark as sent", "arrowRight", "btn-soft");
        out += b("export", "Export PDF / JPG", "download", st === "paid" ? "btn-primary" : "");
        if (st !== "paid") out += b("pay", "Record payment", "wallet", "btn-primary");
      }
      view.querySelector("#q-actions").innerHTML = out;
    }
    let panel = null;
    if (view.querySelector("#pay-panel")) {
      panel = await mountPaymentPanel(view.querySelector("#pay-panel"), doc, { onChange: () => reload() });
    }
    let busy = false;
    view.addEventListener("click", async (e) => {
      const sw = e.target.closest("[data-view]");
      if (sw) {
        const showPv = sw.dataset.view === "preview";
        editorEl.classList.toggle("show-preview", showPv);
        view.querySelectorAll(".editor-switch [data-view]").forEach((x) => {
          const a2 = x === sw;
          x.classList.toggle("active", a2);
          x.setAttribute("aria-selected", String(a2));
        });
        if (showPv) drawPreview();
        return;
      }
      const a = e.target.closest("[data-act]");
      if (!a || !ACTIONS[a.dataset.act] || busy || !view.contains(a) || a.closest("#line-items") || a.closest(".combo")) return;
      busy = true;
      try {
        await ACTIONS[a.dataset.act]();
      } catch (err) {
        console.error(err);
        toast(err.message, "error");
      } finally {
        busy = false;
      }
    });
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!readOnly) ACTIONS.save();
      }
    };
    document.addEventListener("keydown", onKey);
    const onUnload = (e) => {
      if (dirty && hasContent(doc)) {
        save();
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onUnload);
    const ro = new ResizeObserver(debounce(() => {
      if (pv.clientWidth) drawPreview();
    }, 200));
    ro.observe(pv);
    setLeaveGuard(async () => {
      if (!readOnly && dirty && hasContent(doc)) await save();
      return true;
    });
    drawActions();
    drawTotals();
    showSaveState();
    await drawPreview();
    const tick = setInterval(showSaveState, 3e4);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeunload", onUnload);
      ro.disconnect();
      clearInterval(tick);
      drawSeq++;
    };
  }
  var renderInvoiceEditor = (view, params) => renderEditor(view, params, "invoice");

  // js/modules/quotations.js
  async function renderList3(view) {
    let q = "";
    let status = "";
    mount(view, html`
    <div class="page-head">
      <div><h1>Quotations</h1><p>Create, send and track quotations in English or বাংলা.</p></div>
      <div class="page-actions"><a class="btn btn-primary" href="#/quotations/new">${icon("plus")} New quotation</a></div>
    </div>
    <div class="status-chips" id="q-chips" role="tablist" aria-label="Filter by status"></div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:440px">${searchBox({ placeholder: "Search by number, client or project" })}</div>
      </div>
      <div id="q-list"></div>
    </section>`);
    const all = (await listDocuments("quotation")).filter((d) => !d.archived).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    const rowsData = all.map((d) => ({ d, st: quotationStatus(d), total: documentTotals(d).total }));
    const drawChips = () => {
      const counts = Object.fromEntries(QUOTATION_STATUSES.map((s) => [s, rowsData.filter((r) => r.st === s).length]));
      view.querySelector("#q-chips").innerHTML = [["", `All (${rowsData.length})`], ...QUOTATION_STATUSES.filter((s) => counts[s]).map((s) => [s, `${STATUS_LABEL[s]} (${counts[s]})`])].map(([v, l]) => `<button type="button" role="tab" class="chip ${v === status ? "active" : ""}" aria-selected="${v === status}" data-status="${v}">${l}</button>`).join("");
    };
    const listEl = view.querySelector("#q-list");
    const draw = () => {
      drawChips();
      if (!all.length) {
        mount(listEl, emptyState({ iconName: "quotation", title: "No quotations yet", text: "Create your first quotation. It saves automatically while you type.", action: html`<a class="btn btn-primary" href="#/quotations/new">${icon("plus")} New quotation</a>` }));
        return;
      }
      const s = q.trim().toLowerCase();
      const rows = rowsData.filter((r) => (!status || r.st === status) && (!s || [r.d.number, r.d.client?.name, r.d.projectTitle, r.d.clientId].join(" ").toLowerCase().includes(s)));
      mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Number</th><th>Client &amp; project</th><th class="hide-sm">Issued</th><th class="hide-sm">Valid until</th><th class="right">Total</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(({ d, st, total }) => html`<tr>
        <td class="nowrap"><a href="#/quotations/${d.id}"><strong>${d.number || "Draft"}</strong></a><div class="small muted">${d.language === "bn" ? "\u09AC\u09BE\u0982\u09B2\u09BE" : "English"}</div></td>
        <td><div class="wrap">${d.client?.name || html`<span class="muted">No client yet</span>`}</div><div class="small muted wrap">${d.projectTitle || ""}</div></td>
        <td class="hide-sm nowrap">${formatDate(d.issueDate)}</td>
        <td class="hide-sm nowrap">${formatDate(d.validUntil)}</td>
        <td class="right nowrap num">${formatMoney(total, { currency: d.currency })}</td>
        <td>${badge(STATUS_LABEL[st], STATUS_TONE[st])}</td>
        <td class="right nowrap">
          <a class="btn btn-sm btn-ghost" href="#/quotations/${d.id}">${d.status === "draft" ? "Edit" : "Open"}</a>
          <button type="button" class="btn btn-sm btn-ghost hide-sm" data-dup="${d.id}" title="Duplicate as a new draft">Duplicate</button>
        </td></tr>`)}</tbody></table></div>` : html`<div class="card-body muted">No quotations match.</div>`);
    };
    draw();
    on(view, "input", "input[name=q]", debounce((e) => {
      q = e.target.value;
      draw();
    }, 150));
    on(view, "click", "[data-status]", (e, el2) => {
      status = el2.dataset.status;
      draw();
    });
    on(view, "click", "[data-dup]", async (e, el2) => {
      const d = all.find((x) => x.id === el2.dataset.dup);
      const copy = await duplicateDocument(d);
      toast(`Copy created as ${copy.number}.`);
      navigate(`/quotations/${copy.id}`);
    });
  }
  async function render13(view, params) {
    if (params.id) return renderEditor(view, params);
    return renderList3(view);
  }

  // js/modules/invoices.js
  async function renderList4(view) {
    let q = "";
    let status = "";
    mount(view, html`
    <div class="page-head">
      <div><h1>Invoices</h1><p>Issue invoices, record payments and follow every balance.</p></div>
      <div class="page-actions">
        <a class="btn" href="#/quotations">${icon("quotation")} From a quotation</a>
        <a class="btn btn-primary" href="#/invoices/new">${icon("plus")} New invoice</a></div>
    </div>
    <div class="stats inv-stats" id="inv-stats"></div>
    <div class="status-chips" id="inv-chips" role="tablist" aria-label="Filter by status"></div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:440px">${searchBox({ placeholder: "Search by number, client or project" })}</div>
      </div>
      <div id="inv-list"></div>
    </section>`);
    const [docs, payments] = await Promise.all([listDocuments("invoice"), getAll("payments")]);
    const byInv = /* @__PURE__ */ new Map();
    payments.forEach((p) => {
      if (!byInv.has(p.invoiceId)) byInv.set(p.invoiceId, []);
      byInv.get(p.invoiceId).push(p);
    });
    const all = docs.filter((d) => !d.archived).sort((a, b) => (b.issueDate || "").localeCompare(a.issueDate || "") || (b.updatedAt || "").localeCompare(a.updatedAt || ""));
    const rowsData = all.map((d) => ({ d, s: invoiceSummary(d, byInv.get(d.id) || []) }));
    const open = rowsData.filter((r) => !["draft", "cancelled"].includes(r.s.status));
    const outBy = {};
    open.forEach((r) => {
      if (r.s.outstanding > 0) outBy[r.d.currency] = (outBy[r.d.currency] || 0) + r.s.outstanding;
    });
    const overdue = open.filter((r) => r.s.status === "overdue").length;
    mount(view.querySelector("#inv-stats"), html`
    <div class="card stat"><div class="stat-label">Outstanding balance</div><div class="stat-value num">${Object.keys(outBy).length ? Object.entries(outBy).map(([c, v]) => formatMoney(v, { currency: c })).join(" \xB7 ") : formatMoney(0, { currency: "BDT" })}</div></div>
    <div class="card stat"><div class="stat-label">Waiting for payment</div><div class="stat-value">${open.filter((r) => ["unpaid", "sent", "partiallyPaid", "overdue"].includes(r.s.status)).length}</div></div>
    <div class="card stat"><div class="stat-label">Overdue</div><div class="stat-value" style="color:${overdue ? "var(--c-error)" : "inherit"}">${overdue}</div></div>
    <div class="card stat"><div class="stat-label">Paid</div><div class="stat-value">${open.filter((r) => r.s.status === "paid").length}</div></div>`);
    const drawChips = () => {
      const counts = Object.fromEntries(INVOICE_STATUSES.map((s) => [s, rowsData.filter((r) => r.s.status === s).length]));
      view.querySelector("#inv-chips").innerHTML = [["", `All (${rowsData.length})`], ...INVOICE_STATUSES.filter((s) => counts[s]).map((s) => [s, `${STATUS_LABEL[s]} (${counts[s]})`])].map(([v, l]) => `<button type="button" role="tab" class="chip ${v === status ? "active" : ""}" aria-selected="${v === status}" data-status="${v}">${l}</button>`).join("");
    };
    const listEl = view.querySelector("#inv-list");
    const draw = () => {
      drawChips();
      if (!all.length) {
        mount(listEl, emptyState({ iconName: "invoice", title: "No invoices yet", text: "Create an invoice, or convert an approved quotation into one.", action: html`<a class="btn btn-primary" href="#/invoices/new">${icon("plus")} New invoice</a>` }));
        return;
      }
      const s = q.trim().toLowerCase();
      const rows = rowsData.filter((r) => (!status || r.s.status === status) && (!s || [r.d.number, r.d.client?.name, r.d.projectTitle, r.d.quotationNumber].join(" ").toLowerCase().includes(s)));
      mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
      <thead><tr><th>Number</th><th>Client &amp; project</th><th class="hide-sm">Issued</th><th class="hide-sm">Due</th><th class="right">Total</th><th class="right">Balance</th><th>Status</th><th></th></tr></thead>
      <tbody>${rows.map(({ d, s: sum }) => html`<tr>
        <td class="nowrap"><a href="#/invoices/${d.id}"><strong>${d.number || "Draft"}</strong></a><div class="small muted">${d.quotationNumber ? `from ${d.quotationNumber}` : d.language === "bn" ? "\u09AC\u09BE\u0982\u09B2\u09BE" : "English"}</div></td>
        <td><div class="wrap">${d.client?.name || html`<span class="muted">No client yet</span>`}</div><div class="small muted wrap">${d.projectTitle || ""}</div></td>
        <td class="hide-sm nowrap">${formatDate(d.issueDate)}</td>
        <td class="hide-sm nowrap">${formatDate(d.dueDate)}</td>
        <td class="right nowrap num">${formatMoney(sum.total, { currency: d.currency })}</td>
        <td class="right nowrap num">${["draft", "cancelled"].includes(sum.status) ? "\u2014" : formatMoney(sum.outstanding, { currency: d.currency })}</td>
        <td>${badge(STATUS_LABEL[sum.status], STATUS_TONE[sum.status])}</td>
        <td class="right nowrap">
          <a class="btn btn-sm btn-ghost" href="#/invoices/${d.id}">${d.status === "draft" ? "Edit" : "Open"}</a>
          <button type="button" class="btn btn-sm btn-ghost hide-sm" data-dup="${d.id}" title="Duplicate as a new draft">Duplicate</button>
        </td></tr>`)}</tbody></table></div>` : html`<div class="card-body muted">No invoices match.</div>`);
    };
    draw();
    on(view, "input", "input[name=q]", debounce((e) => {
      q = e.target.value;
      draw();
    }, 150));
    on(view, "click", "[data-status]", (e, el2) => {
      status = el2.dataset.status;
      draw();
    });
    on(view, "click", "[data-dup]", async (e, el2) => {
      const copy = await duplicateDocument(all.find((x) => x.id === el2.dataset.dup));
      toast(`Copy created as ${copy.number}.`);
      navigate(`/invoices/${copy.id}`);
    });
  }
  async function render14(view, params) {
    if (params.id) return renderInvoiceEditor(view, params);
    return renderList4(view);
  }

  // js/modules/payments.js
  async function recordForAnyInvoice(preselectId = null) {
    const [docs, payments] = await Promise.all([getAll("documents"), getAll("payments")]);
    const open = docs.filter((d) => d.type === "invoice" && !["draft", "cancelled"].includes(d.status)).map((d) => ({ d, s: invoiceSummary(d, payments.filter((p) => p.invoiceId === d.id)) })).filter((r) => r.s.outstanding > 0).sort((a, b) => (a.d.dueDate || "").localeCompare(b.d.dueDate || ""));
    let inv = preselectId ? docs.find((d) => d.id === preselectId) : null;
    if (!inv) {
      if (!open.length) {
        toast("No issued invoice has a balance due. Issue an invoice first.", "warning");
        return null;
      }
      let picked = null;
      await modal({
        title: "Record payment",
        body: html`<div class="field"><label for="pick-inv">Which invoice was paid?</label>
        <select class="input" id="pick-inv">${open.map((r) => html`<option value="${r.d.id}">${r.d.number} · ${r.d.client?.name || ""} · due ${formatMoney(r.s.outstanding, { currency: r.d.currency })}</option>`)}</select></div>`,
        actions: [{ label: "Cancel", value: null }, { label: "Continue", value: "go", kind: "primary" }],
        onAction: (v, m) => {
          if (v === "go") picked = m.querySelector("#pick-inv").value;
          return true;
        }
      });
      if (!picked) return null;
      inv = docs.find((d) => d.id === picked);
    }
    return openPaymentDialog(inv);
  }
  async function renderPage(view, params) {
    let tab = params.id === "receipt" || params.query?.tab === "receipts" ? "receipts" : "payments";
    let q = "";
    mount(view, html`
    <div class="page-head">
      <div><h1>Payments &amp; Receipts</h1><p>Every payment is kept as its own record. Receipts are made from payments.</p></div>
      <div class="page-actions"><button type="button" class="btn btn-primary" data-act="record">${icon("plus")} Record payment</button></div>
    </div>
    <div class="tabs" role="tablist">
      <a href="#/payments" role="tab" data-tab="payments">Payments</a>
      <a href="#/payments?tab=receipts" role="tab" data-tab="receipts">Receipts</a>
    </div>
    <div id="pending-receipts"></div>
    <section class="card">
      <div class="card-head" style="gap:16px;flex-wrap:wrap">
        <div style="flex:1 1 280px;max-width:440px">${searchBox({ placeholder: "Search by number, client, invoice or transaction ID" })}</div>
      </div>
      <div id="pay-list"></div>
    </section>`);
    const [payments, docs] = await Promise.all([listPayments(), getAll("documents")]);
    const docById = new Map(docs.map((d) => [d.id, d]));
    const receipts = docs.filter((d) => d.type === "receipt").sort((a, b) => (b.number || "").localeCompare(a.number || ""));
    const listEl = view.querySelector("#pay-list");
    const money2 = (v, c) => formatMoney(v, { currency: c });
    const draw = () => {
      view.querySelectorAll("[data-tab]").forEach((a) => {
        const on_ = a.dataset.tab === tab;
        a.classList.toggle("active", on_);
        a.setAttribute("aria-selected", String(on_));
      });
      const s = q.trim().toLowerCase();
      const pending = payments.filter((p) => !p.reversed && !p.receiptId);
      const pend = view.querySelector("#pending-receipts");
      pend.innerHTML = "";
      if (tab === "receipts" && pending.length) {
        mount(pend, html`<div class="alert" style="margin-bottom:16px">${icon("receipt")}<div style="flex:1">
        <strong>${pending.length} payment${pending.length > 1 ? "s have" : " has"} no receipt yet.</strong>
        <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">${pending.map((p) => html`<button type="button" class="btn btn-sm" data-receipt="${p.id}">Create receipt for ${p.id} · ${money2(p.amount, p.currency || docById.get(p.invoiceId)?.currency)}</button>`)}</div></div></div>`);
      }
      if (tab === "payments") {
        if (!payments.length) {
          mount(listEl, emptyState({ iconName: "payment", title: "No payments yet", text: "Record a payment against an issued invoice. Partial payments and instalments are fine." }));
          return;
        }
        const rows = payments.filter((p) => !s || [p.id, p.invoiceNumber, p.transactionId, p.methodLabel, docById.get(p.invoiceId)?.client?.name].join(" ").toLowerCase().includes(s));
        mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Date</th><th>Payment</th><th>Invoice &amp; client</th><th class="hide-sm">Transaction ID</th><th class="right">Amount</th><th>Receipt</th><th></th></tr></thead>
        <tbody>${rows.map((p) => {
          const inv = docById.get(p.invoiceId);
          const rc = p.receiptId && docById.get(p.receiptId);
          return html`<tr class="${p.reversed ? "reversed" : ""}">
          <td class="nowrap">${formatDate(p.date)}</td>
          <td class="nowrap"><strong>${p.id}</strong><div class="small muted">${p.methodLabel}</div></td>
          <td><a href="#/invoices/${p.invoiceId}">${p.invoiceNumber || inv?.number || ""}</a><div class="small muted wrap">${inv?.client?.name || ""}</div></td>
          <td class="hide-sm wrap">${p.transactionId || "\u2014"}</td>
          <td class="right nowrap num">${money2(p.amount, p.currency || inv?.currency)}</td>
          <td class="nowrap">${rc ? html`<a href="#/receipts/${rc.id}">${rc.number}</a>` : p.reversed ? "\u2014" : html`<button type="button" class="btn btn-sm btn-soft" data-receipt="${p.id}">Create</button>`}</td>
          <td class="right">${p.reversed ? html`<span title="${p.reversedReason}">${badge("Reversed", "error")}</span>` : html`<button type="button" class="btn btn-sm btn-ghost" data-reverse="${p.id}">Reverse</button>`}</td>
        </tr>`;
        })}</tbody></table></div>` : html`<div class="card-body muted">No payments match.</div>`);
      } else {
        if (!receipts.length) {
          mount(listEl, emptyState({ iconName: "receipt", title: "No receipts yet", text: "A receipt is created when you record a payment, or later from the payment list." }));
          return;
        }
        const rows = receipts.filter((r) => !s || [r.number, r.invoiceNumber, r.client?.name, r.payment?.transactionId].join(" ").toLowerCase().includes(s));
        mount(listEl, rows.length ? html`<div class="table-wrap"><table class="table stack-sm">
        <thead><tr><th>Receipt</th><th>Client</th><th class="hide-sm">Invoice</th><th class="hide-sm">Paid on</th><th class="right">Amount</th><th class="right hide-sm">Remaining</th><th>Status</th></tr></thead>
        <tbody>${rows.map((r) => html`<tr>
          <td class="nowrap"><a href="#/receipts/${r.id}"><strong>${r.number}</strong></a><div class="small muted">${r.language === "bn" ? "\u09AC\u09BE\u0982\u09B2\u09BE" : "English"}</div></td>
          <td class="wrap">${r.client?.name || ""}</td>
          <td class="hide-sm nowrap"><a href="#/invoices/${r.invoiceId}">${r.invoiceNumber}</a></td>
          <td class="hide-sm nowrap">${formatDate(r.paymentDate)}</td>
          <td class="right nowrap num">${money2(r.amount, r.currency)}</td>
          <td class="right nowrap num hide-sm">${money2(r.figures?.remaining || 0, r.currency)}</td>
          <td>${r.status === "void" ? badge("Void", "error") : badge(r.figures?.remaining > 0 ? "Partial payment" : "Paid in full", r.figures?.remaining > 0 ? "warning" : "success")}</td>
        </tr>`)}</tbody></table></div>` : html`<div class="card-body muted">No receipts match.</div>`);
      }
    };
    draw();
    on(view, "click", "[data-tab]", (e, a) => {
      e.preventDefault();
      tab = a.dataset.tab;
      history.replaceState(null, "", a.getAttribute("href"));
      draw();
    });
    on(view, "input", "input[name=q]", debounce((e) => {
      q = e.target.value;
      draw();
    }, 150));
    on(view, "click", "[data-act=record]", async () => {
      if (await recordForAnyInvoice()) navigate("/payments");
    });
    on(view, "click", "[data-receipt]", async (e, b) => {
      b.disabled = true;
      try {
        const rc = await createReceipt(b.dataset.receipt);
        toast(`Receipt ${rc.number} created.`);
        navigate(`/receipts/${rc.id}`);
      } catch (err) {
        toast(err.message, "error");
        b.disabled = false;
      }
    });
    on(view, "click", "[data-reverse]", async (e, b) => {
      const p = payments.find((x) => x.id === b.dataset.reverse);
      const reason = await askReversal(p, p.currency || docById.get(p.invoiceId)?.currency);
      if (!reason) return;
      try {
        await reversePayment(p.id, reason);
        toast(`Payment ${p.id} reversed.`);
        navigate("/payments");
      } catch (err) {
        toast(err.message, "error");
      }
    });
    if (params.id === "new") {
      const r = await recordForAnyInvoice(params.query?.invoice || null);
      if (r) navigate(r.receipt ? `/receipts/${r.receipt.id}` : "/payments");
    }
  }
  function measureHost3() {
    let h = document.getElementById("doc-live-measure");
    if (!h) {
      h = document.createElement("div");
      h.id = "doc-live-measure";
      h.className = "doc-measure";
      document.body.appendChild(h);
    }
    return h;
  }
  async function renderReceipt(view, params) {
    const rc = await get("documents", params.id);
    if (!rc || rc.type !== "receipt") {
      mount(view, html`<div class="alert alert-error">${icon("alert")} Receipt not found.</div>`);
      return;
    }
    const f = rc.figures || {};
    const m = (v) => formatMoney(v, { currency: rc.currency });
    const isVoid = rc.status === "void";
    mount(view, html`<div class="editor-page">
    <div class="page-head editor-head"><div>
      <a class="back-link" href="#/payments?tab=receipts">${icon("chevronLeft")} Payments &amp; Receipts</a>
      <h1 class="row" style="gap:10px;align-items:center">${rc.number} ${isVoid ? badge("Void", "error") : badge(f.remaining > 0 ? "Partial payment" : "Paid in full", f.remaining > 0 ? "warning" : "success")}</h1>
      <p class="muted" style="margin:4px 0 0">${rc.client?.name || ""} · ${m(rc.amount)} for <a href="#/invoices/${rc.invoiceId}">${rc.invoiceNumber}</a></p></div>
      <div class="page-actions"><a class="btn btn-ghost" href="#/invoices/${rc.invoiceId}">${icon("invoice")} Open invoice</a>
        <button type="button" class="btn btn-primary" data-act="export">${icon("download")} Export PDF / JPG</button></div>
    </div>
    ${isVoid ? html`<div class="alert alert-error" style="margin-bottom:16px">${icon("alert")}<div>This receipt is void because payment ${rc.paymentId} was reversed${rc.voidReason ? html`: <em>${rc.voidReason}</em>` : ""}. It is kept for your records.</div></div>` : ""}
    <div class="editor-switch" role="tablist" aria-label="View">
      <button type="button" role="tab" class="active" aria-selected="true" data-view="form">${icon("edit")} Details</button>
      <button type="button" role="tab" aria-selected="false" data-view="preview">${icon("file")} Preview</button>
    </div>
    <div class="editor" id="editor">
      <div class="editor-form">
        <section class="card card-pad form-section">
          <h3>Payment</h3>
          <dl class="kv" style="margin-top:12px">
            <dt>Payment</dt><dd>${rc.paymentId} · ${formatDate(rc.payment?.date)}</dd>
            <dt>Method</dt><dd>${rc.payment?.method || "\u2014"}</dd>
            <dt>Transaction ID</dt><dd>${rc.payment?.transactionId || "\u2014"}</dd>
            <dt>Reference</dt><dd>${rc.payment?.reference || "\u2014"}</dd>
          </dl>
        </section>
        <section class="card card-pad form-section">
          <h3>Balance at the time of this payment</h3>
          <div class="totals-box" style="max-width:none;margin-left:0">
            <div><span>Invoice total</span><span class="num">${m(f.invoiceTotal)}</span></div>
            <div><span>Previous payments${f.earlierCount ? ` (${f.earlierCount})` : ""}</span><span class="num">${m(f.previous)}</span></div>
            <div><span>This payment</span><span class="num">${m(f.current)}</span></div>
            <div><span>Total paid to date</span><span class="num">${m(f.cumulative)}</span></div>
            <div class="grand"><span>Remaining balance</span><span class="num">${m(f.remaining)}</span></div>
          </div>
          <p class="small muted" style="margin:10px 0 0">These figures are frozen when the receipt is made, so later payments never change this receipt.</p>
        </section>
        <section class="card card-pad form-section">
          <h3>On the document</h3>
          <form id="rc-form" class="form-grid" style="margin-top:12px">
            ${segmented({ name: "language", label: "Receipt language", value: rc.language, options: { en: "English", bn: "\u09AC\u09BE\u0982\u09B2\u09BE" } })}
            <div></div>
            ${textArea({ name: "notes", label: "Note printed on the receipt (optional)", value: rc.notes, rows: 2, cls: "span-2" })}
          </form>
          <p class="small muted" id="rc-saved" style="margin:8px 0 0" role="status" aria-live="polite"></p>
        </section>
      </div>
      <aside class="editor-preview" aria-label="Receipt preview"><div class="preview-sticky">
        <div class="preview-head"><span><strong>Preview</strong> <span class="muted" id="pv-info"></span></span></div>
        <div class="doc-preview" id="live-preview"><div class="muted small">Preparing preview…</div></div>
      </div></aside>
    </div></div>`);
    const pv = view.querySelector("#live-preview");
    let seq = 0;
    const draw = async () => {
      const n = ++seq;
      const ctx = await renderContext(rc);
      const pages = await renderPages(rc, ctx, measureHost3());
      if (n !== seq || !pv.isConnected) return;
      showScaled(pv, pages, Math.max(260, Math.min(pv.clientWidth - 32, 720)));
      view.querySelector("#pv-info").textContent = `\xB7 ${pages.length} page${pages.length > 1 ? "s" : ""} \xB7 A4`;
    };
    const persist = debounce(async () => {
      await saveReceiptNote(rc, rc.notes);
      view.querySelector("#rc-saved").textContent = "Saved.";
    }, 700);
    const form = view.querySelector("#rc-form");
    form.addEventListener("change", (e) => {
      if (e.target.name === "language") {
        rc.language = e.target.value;
        persist();
        draw();
      }
    });
    form.addEventListener("input", debounce((e) => {
      if (e.target.name === "notes") {
        rc.notes = e.target.value;
        persist();
        draw();
      }
    }, 250));
    view.addEventListener("click", async (e) => {
      const sw = e.target.closest("[data-view]");
      if (sw) {
        view.querySelector("#editor").classList.toggle("show-preview", sw.dataset.view === "preview");
        view.querySelectorAll(".editor-switch [data-view]").forEach((x) => {
          x.classList.toggle("active", x === sw);
          x.setAttribute("aria-selected", String(x === sw));
        });
        draw();
        return;
      }
      if (e.target.closest("[data-act=export]")) openExportDialog(rc);
    });
    const ro = new ResizeObserver(debounce(() => {
      if (pv.clientWidth) draw();
    }, 200));
    ro.observe(pv);
    await draw();
    return () => {
      ro.disconnect();
      seq++;
    };
  }
  async function render15(view, params) {
    return renderPage(view, params);
  }

  // js/preview/sample-data.js
  var SAMPLE_RATES = [3e3, 6500, 1500, 12e3, 2e4, 25e3, 5e3, 35e3];
  async function seedSampleData() {
    const today = todayISO();
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const ago = (days) => addDaysISO(today, -days);
    const ts = (days, h = 10) => new Date(Date.now() - days * 864e5 - h * 36e5).toISOString();
    const settings = [
      { key: "profile", value: {
        fullName: "Zubayya Nowsin",
        brandName: "Zubayya Nowsin",
        title: "Video Editor | Social Media Content Strategist | Creative Professional",
        description: "Video editing, motion graphics and social media content for brands.",
        email: "hello@example.com",
        phone: "+880 1700-000000",
        whatsapp: "+880 1700-000000",
        website: "www.example.com",
        address: "Dhanmondi, Dhaka 1209, Bangladesh",
        logo: null,
        signature: null,
        signatureName: "Zubayya Nowsin"
      } },
      { key: "paymentMethods", value: [
        { id: "pm_bkash", type: "bkash", label: "bKash", enabled: true, accountHolder: "Zubayya Nowsin", mobileNumber: "01700-000000", walletType: "Personal", instructions: "Send Money \u0995\u09B0\u09C1\u09A8 \u098F\u09AC\u0982 \u09B0\u09C7\u09AB\u09BE\u09B0\u09C7\u09A8\u09CD\u09B8\u09C7 \u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09B2\u09BF\u0996\u09C1\u09A8\u0964", bankName: "", branch: "", accountNumber: "", accountType: "Savings", routingNumber: "", swift: "", methodName: "" },
        { id: "pm_bank", type: "bank", label: "Bank Transfer", enabled: true, accountHolder: "Zubayya Nowsin", bankName: "Sample Bank PLC", branch: "Dhanmondi Branch", accountNumber: "1234567890123", accountType: "Savings", routingNumber: "000000000", swift: "", instructions: "Please use the invoice number as the transfer reference.", mobileNumber: "", walletType: "Personal", methodName: "" },
        { id: "pm_nagad", type: "nagad", label: "Nagad", enabled: false, accountHolder: "Zubayya Nowsin", mobileNumber: "01800-000000", walletType: "Personal", instructions: "", bankName: "", branch: "", accountNumber: "", accountType: "Savings", routingNumber: "", swift: "", methodName: "" }
      ] },
      { key: "preferences", value: { ...defaultPreferences() } },
      { key: "numbering", value: defaultNumbering() },
      { key: "templates", value: defaultTemplates() },
      { key: "setup", value: { completed: true, at: now, sample: true } }
    ];
    const clients = [
      { id: "CL-001", name: "Bright Leaf Agency", contactPerson: "Tanvir Ahmed", designation: "Marketing Manager", email: "tanvir@brightleaf.example", phone: "+880 1711-000001", whatsapp: "+880 1711-000001", address: "Gulshan 2, Dhaka", country: "Bangladesh", preferredLanguage: "en", notes: "Monthly social media retainer." },
      { id: "CL-002", name: "\u09B6\u09BE\u09AA\u09B2\u09BE \u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995\u09B8", contactPerson: "\u09A8\u09C1\u09B8\u09B0\u09BE\u09A4 \u099C\u09BE\u09B9\u09BE\u09A8", designation: "\u09B8\u09CD\u09AC\u09A4\u09CD\u09AC\u09BE\u09A7\u09BF\u0995\u09BE\u09B0\u09C0", email: "info@shapla.example", phone: "+880 1811-000002", whatsapp: "+880 1811-000002", address: "\u09AE\u09BF\u09B0\u09AA\u09C1\u09B0 \u09E7\u09E6, \u09A2\u09BE\u0995\u09BE", country: "Bangladesh", preferredLanguage: "bn", notes: "\u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC \u09A1\u0995\u09C1\u09AE\u09C7\u09A8\u09CD\u099F \u09AA\u099B\u09A8\u09CD\u09A6 \u0995\u09B0\u09C7\u09A8\u0964" },
      { id: "CL-003", name: "Nordic Pixel Studio", contactPerson: "Emma Larsen", designation: "Producer", email: "emma@nordicpixel.example", phone: "+47 400 00 000", whatsapp: "", address: "Oslo, Norway", country: "Norway", preferredLanguage: "en", notes: "Pays in USD." },
      { id: "CL-004", name: "Dhaka Food Hub", contactPerson: "Rafiq Hasan", designation: "Founder", email: "rafiq@dhakafood.example", phone: "+880 1911-000004", whatsapp: "+880 1911-000004", address: "Banani, Dhaka", country: "Bangladesh", preferredLanguage: "bn", notes: "" }
    ].map((c, i) => ({ ...c, nameLower: c.name.toLowerCase(), archived: false, createdAt: ts(40 - i * 5), updatedAt: ts(10 - i * 2) }));
    const services = STARTER_SERVICES.map((s, i) => ({
      id: `SV-${String(i + 1).padStart(3, "0")}`,
      nameEn: s.nameEn,
      nameBn: s.nameBn,
      description: "",
      category: s.category,
      rate: SAMPLE_RATES[i] * 100,
      unit: s.unit,
      currency: "BDT",
      notes: "",
      archived: false,
      createdAt: ts(45),
      updatedAt: ts(45)
    }));
    const clientSnap = (c) => ({ name: c.name, contactPerson: c.contactPerson, email: c.email, phone: c.phone, address: c.address });
    const item = (svcIdx, qty, rate, lang = "en", discount = null) => ({
      id: "it" + Math.random().toString(36).slice(2, 8),
      serviceId: services[svcIdx].id,
      name: lang === "bn" ? services[svcIdx].nameBn : services[svcIdx].nameEn,
      description: "",
      quantity: qty,
      unit: services[svcIdx].unit,
      unitPrice: rate * 100,
      discount
    });
    const base = (o) => ({ archived: false, history: [], project: {}, terms: {}, tax: { enabled: false, rate: 0 }, discount: null, bnNumerals: "bn", paymentMethodIds: [], ...o });
    const EN_TERMS = {
      paymentTerms: "50% advance to start the work. The remaining 50% is due on final delivery.",
      advancePayment: "The advance confirms your booking and production schedule.",
      deliveryTimeline: "First drafts within 5 working days after the brief and raw footage are received.",
      revisionPolicy: "- Two rounds of revisions are included per video.\n- Further revisions are charged per hour.",
      terms: "- Prices are valid until the date shown above.\n- Raw footage, music licences and stock assets are provided by the client unless listed above.\n- Final files are delivered after full payment.",
      notes: "Thank you for considering this proposal. I look forward to working with you."
    };
    const BN_TERMS = {
      paymentTerms: "\u0995\u09BE\u099C \u09B6\u09C1\u09B0\u09C1\u09B0 \u0986\u0997\u09C7 \u09EB\u09E6% \u0985\u0997\u09CD\u09B0\u09BF\u09AE \u098F\u09AC\u0982 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF\u09B0 \u09B8\u09AE\u09AF\u09BC \u09AC\u09BE\u0995\u09BF \u09EB\u09E6% \u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09AF\u09CB\u0997\u09CD\u09AF\u0964",
      advancePayment: "\u0985\u0997\u09CD\u09B0\u09BF\u09AE \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AE\u09BE\u09A7\u09CD\u09AF\u09AE\u09C7 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09B6\u09A8\u09C7\u09B0 \u09B8\u09AE\u09AF\u09BC\u09B8\u09C2\u099A\u09BF \u09A8\u09BF\u09B6\u09CD\u099A\u09BF\u09A4 \u0995\u09B0\u09BE \u09B9\u09AC\u09C7\u0964",
      deliveryTimeline: "\u09AC\u09CD\u09B0\u09BF\u09AB \u0993 \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C0\u09AF\u09BC \u09AB\u09C1\u099F\u09C7\u099C \u09AA\u09BE\u0993\u09AF\u09BC\u09BE\u09B0 \u09AA\u09B0 \u09EB \u0995\u09B0\u09CD\u09AE\u09A6\u09BF\u09AC\u09B8\u09C7\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u09AA\u09CD\u09B0\u09A5\u09AE \u0996\u09B8\u09A1\u09BC\u09BE\u0964",
      revisionPolicy: "- \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09AD\u09BF\u09A1\u09BF\u0993\u09B0 \u099C\u09A8\u09CD\u09AF \u09A6\u09C1\u0987\u09AC\u09BE\u09B0 \u09B8\u0982\u09B6\u09CB\u09A7\u09A8 \u0985\u09A8\u09CD\u09A4\u09B0\u09CD\u09AD\u09C1\u0995\u09CD\u09A4\u0964\n- \u0985\u09A4\u09BF\u09B0\u09BF\u0995\u09CD\u09A4 \u09B8\u0982\u09B6\u09CB\u09A7\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0998\u09A3\u09CD\u099F\u09BE\u09AA\u09CD\u09B0\u09A4\u09BF \u099A\u09BE\u09B0\u09CD\u099C \u09AA\u09CD\u09B0\u09AF\u09CB\u099C\u09CD\u09AF\u0964",
      terms: "- \u0989\u09B2\u09CD\u09B2\u09BF\u0996\u09BF\u09A4 \u09A4\u09BE\u09B0\u09BF\u0996 \u09AA\u09B0\u09CD\u09AF\u09A8\u09CD\u09A4 \u09AE\u09C2\u09B2\u09CD\u09AF \u0995\u09BE\u09B0\u09CD\u09AF\u0995\u09B0 \u09A5\u09BE\u0995\u09AC\u09C7\u0964\n- \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AA\u09B0 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09AB\u09BE\u0987\u09B2 \u09B9\u09B8\u09CD\u09A4\u09BE\u09A8\u09CD\u09A4\u09B0 \u0995\u09B0\u09BE \u09B9\u09AC\u09C7\u0964\n- \u09AE\u09BF\u0989\u099C\u09BF\u0995 \u09B2\u09BE\u0987\u09B8\u09C7\u09A8\u09CD\u09B8 \u0993 \u09B8\u09CD\u099F\u0995 \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u0996\u09B0\u099A \u0995\u09CD\u09B2\u09BE\u09AF\u09BC\u09C7\u09A8\u09CD\u099F \u09AC\u09B9\u09A8 \u0995\u09B0\u09AC\u09C7\u09A8\u0964",
      notes: "\u0986\u09AA\u09A8\u09BE\u09B0 \u0986\u0997\u09CD\u09B0\u09B9\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0986\u09A8\u09CD\u09A4\u09B0\u09BF\u0995 \u09A7\u09A8\u09CD\u09AF\u09AC\u09BE\u09A6\u0964 \u098F\u0995\u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u099C \u0995\u09B0\u09BE\u09B0 \u0985\u09AA\u09C7\u0995\u09CD\u09B7\u09BE\u09AF\u09BC \u09B0\u0987\u09B2\u09BE\u09AE\u0964"
    };
    const withDesc = (it, description) => ({ ...it, description });
    const documents = [
      base({ id: "d1", type: "quotation", number: "QT-2026-001", status: "converted", language: "en", currency: "BDT", issueDate: ago(34), validUntil: ago(19), projectTitle: "Winter campaign video series", clientId: "CL-001", client: clientSnap(clients[0]), items: [item(0, 8, 3e3), item(1, 2, 6500)], discount: { type: "percent", value: 10 }, terms: EN_TERMS, paymentMethodIds: ["pm_bank", "pm_bkash"], convertedInvoiceId: "d4", convertedInvoiceNumber: "INV-2026-001", project: { overview: "A series of eight short videos for the winter product campaign across Facebook and Instagram." }, createdAt: ts(34), updatedAt: ts(30) }),
      base({
        id: "d2",
        type: "quotation",
        number: "QT-2026-002",
        status: "sent",
        language: "bn",
        currency: "BDT",
        issueDate: ago(3),
        validUntil: addDaysISO(today, 12),
        projectTitle: "\u09AA\u09A3\u09CD\u09AF \u09AA\u09B0\u09BF\u099A\u09BF\u09A4\u09BF \u09AD\u09BF\u09A1\u09BF\u0993",
        clientId: "CL-002",
        client: clientSnap(clients[1]),
        items: [withDesc(item(6, 4, 5e3, "bn"), "\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0, \u0989\u09AA\u0995\u09BE\u09B0\u09BF\u09A4\u09BE \u0993 \u09AC\u09C8\u09B6\u09BF\u09B7\u09CD\u099F\u09CD\u09AF \u09A4\u09C1\u09B2\u09C7 \u09A7\u09B0\u09C7 \u09E9\u09E6\u2013\u09EA\u09EB \u09B8\u09C7\u0995\u09C7\u09A8\u09CD\u09A1\u09C7\u09B0 \u09AD\u09BF\u09A1\u09BF\u0993; \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09AA\u09CD\u099F \u0993 \u09B8\u09BE\u09AC\u099F\u09BE\u0987\u099F\u09C7\u09B2\u09B8\u09B9\u0964"), withDesc(item(2, 6, 1500, "bn"), "\u09AB\u09C7\u09B8\u09AC\u09C1\u0995 \u0993 \u0987\u09A8\u09B8\u09CD\u099F\u09BE\u0997\u09CD\u09B0\u09BE\u09AE\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09AA\u09CB\u09B8\u09CD\u099F \u09A1\u09BF\u099C\u09BE\u0987\u09A8, \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09A6\u09C1\u0987 \u09AE\u09BE\u09AA\u09C7\u0964")],
        discount: { type: "fixed", value: 2e5 },
        terms: BN_TERMS,
        paymentMethodIds: ["pm_bkash", "pm_bank"],
        project: { overview: "\u09B6\u09BE\u09AA\u09B2\u09BE \u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995\u09B8\u09C7\u09B0 \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09B8\u09BE\u09AE\u09BE\u099C\u09BF\u0995 \u09AE\u09BE\u09A7\u09CD\u09AF\u09AE\u09C7 \u09AA\u09CD\u09B0\u099A\u09BE\u09B0\u09C7\u09B0 \u0989\u09AA\u09AF\u09CB\u0997\u09C0 \u09AD\u09BF\u09A1\u09BF\u0993 \u0993 \u09A1\u09BF\u099C\u09BE\u0987\u09A8 \u09A4\u09C8\u09B0\u09BF\u0964", scope: "- \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09B6\u09C1\u099F\u09BF\u0982 \u09AA\u09B0\u09BF\u0995\u09B2\u09CD\u09AA\u09A8\u09BE \u0993 \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09AA\u09CD\u099F\n- \u09AD\u09BF\u09A1\u09BF\u0993 \u09B8\u09AE\u09CD\u09AA\u09BE\u09A6\u09A8\u09BE, \u0995\u09BE\u09B2\u09BE\u09B0 \u0997\u09CD\u09B0\u09C7\u09A1\u09BF\u0982 \u0993 \u09AC\u09BE\u0982\u09B2\u09BE \u09B8\u09BE\u09AC\u099F\u09BE\u0987\u099F\u09C7\u09B2\n- \u09AA\u09CB\u09B8\u09CD\u099F \u09A1\u09BF\u099C\u09BE\u0987\u09A8 \u0993 \u0995\u09CD\u09AF\u09BE\u09AA\u09B6\u09A8", deliverables: "- \u09EA\u099F\u09BF \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09AD\u09BF\u09A1\u09BF\u0993 (\u09E7\u09E6\u09EE\u09E6\xD7\u09E7\u09EF\u09E8\u09E6)\n- \u09EC\u099F\u09BF \u09AA\u09CB\u09B8\u09CD\u099F \u09A1\u09BF\u099C\u09BE\u0987\u09A8\n- \u09B8\u09CB\u09B0\u09CD\u09B8 \u09AB\u09BE\u0987\u09B2 \u0993 \u098F\u0995\u09CD\u09B8\u09AA\u09CB\u09B0\u09CD\u099F", timeline: "\u09AE\u09CB\u099F \u09E7\u09E8 \u0995\u09B0\u09CD\u09AE\u09A6\u09BF\u09AC\u09B8", milestones: "" },
        createdAt: ts(3),
        updatedAt: ts(3)
      }),
      base({
        id: "d3",
        type: "quotation",
        number: "QT-2026-003",
        status: "draft",
        language: "en",
        currency: "BDT",
        issueDate: today,
        validUntil: addDaysISO(today, 15),
        projectTitle: "Restaurant launch reels",
        clientId: "CL-004",
        client: clientSnap(clients[3]),
        items: [withDesc(item(3, 1, 12e3), "30-second launch advertisement with script, voice-over coordination, colour grading and music licensing support."), withDesc(item(0, 3, 3e3, "en", { type: "percent", value: 10 }), "Chef interview reels, 45\u201360 seconds each, with captions in English and Bangla."), withDesc(item(2, 8, 1500), "Launch-week post designs for Facebook and Instagram.")],
        tax: { enabled: true, rate: 5, label: "VAT" },
        terms: EN_TERMS,
        paymentMethodIds: ["pm_bank", "pm_bkash"],
        project: { overview: "Video and design content for the opening of the new Banani outlet, ready for the launch week.", scope: "- One hero advertisement for paid promotion\n- Three short reels featuring the chef and signature dishes\n- Eight social posts for the launch week", deliverables: "- Final videos in 9:16 and 1:1\n- Post designs in PNG and the editable source files", timeline: "Delivery within 10 working days of the shoot.", milestones: "- Day 1: Brief and shot list\n- Day 3: Shoot\n- Day 8: First drafts\n- Day 10: Final delivery" },
        createdAt: ts(0, 2),
        updatedAt: ts(0, 1)
      }),
      base({ id: "d8", type: "quotation", number: "QT-2026-004", status: "approved", language: "en", currency: "USD", issueDate: ago(6), validUntil: addDaysISO(today, 9), projectTitle: "Product explainer, part 2", clientId: "CL-003", client: clientSnap(clients[2]), items: [{ id: "itq8", serviceId: "SV-002", name: "Motion Graphics", description: "90-second explainer animation in the same style as part 1, 2 revision rounds.", quantity: 1, unit: "Video", unitPrice: 65e3, discount: null }, { id: "itq9", serviceId: null, name: "Voice-over sync & sound design", description: "Client provides the voice-over recording.", quantity: 4, unit: "Hour", unitPrice: 4e3, discount: null }], terms: EN_TERMS, paymentMethodIds: ["pm_bank"], approvedAt: ts(1), createdAt: ts(6), updatedAt: ts(1) }),
      base({ issuedAt: ts(29), terms: { paymentTerms: "Please pay within the due date shown above.", terms: "- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.", notes: "Thank you for your business." }, id: "d4", type: "invoice", number: "INV-2026-001", status: "sent", language: "en", currency: "BDT", issueDate: ago(29), dueDate: ago(22), quotationId: "d1", quotationNumber: "QT-2026-001", projectTitle: "Winter campaign video series", clientId: "CL-001", client: clientSnap(clients[0]), items: [item(0, 8, 3e3), item(1, 2, 6500)], discount: { type: "percent", value: 10 }, paymentMethodIds: ["pm_bank", "pm_bkash"], createdAt: ts(29), updatedAt: ts(12) }),
      base({ issuedAt: ts(10), terms: { paymentTerms: "Please pay within the due date shown above.", terms: "- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.", notes: "Thank you for your business." }, id: "d5", type: "invoice", number: "INV-2026-002", status: "sent", language: "en", currency: "BDT", issueDate: ago(10), dueDate: addDaysISO(today, 5), projectTitle: "Social media management, December", clientId: "CL-001", client: clientSnap(clients[0]), items: [item(5, 1, 25e3), item(2, 12, 1500)], paymentMethodIds: ["pm_bank"], createdAt: ts(10), updatedAt: ts(4) }),
      base({ issuedAt: ts(25), terms: { paymentTerms: "Please pay within the due date shown above.", terms: "- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.", notes: "Thank you for your business." }, id: "d6", type: "invoice", number: "INV-2026-003", status: "sent", language: "en", currency: "USD", issueDate: ago(25), dueDate: ago(11), projectTitle: "Explainer motion graphics", clientId: "CL-003", client: clientSnap(clients[2]), items: [{ id: "itx", serviceId: "SV-002", name: "Motion Graphics", description: "60-second explainer, 2 revisions", quantity: 1, unit: "Video", unitPrice: 45e3, discount: null }], createdAt: ts(25), updatedAt: ts(25) }),
      base({ issuedAt: ts(2), terms: { paymentTerms: "\u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09BF\u09A4 \u09A4\u09BE\u09B0\u09BF\u0996\u09C7\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F \u09B8\u09AE\u09CD\u09AA\u09A8\u09CD\u09A8 \u0995\u09B0\u09BE\u09B0 \u0985\u09A8\u09C1\u09B0\u09CB\u09A7 \u09B0\u0987\u09B2\u0964", terms: "- \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AA\u09B0 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09AB\u09BE\u0987\u09B2 \u09B9\u09B8\u09CD\u09A4\u09BE\u09A8\u09CD\u09A4\u09B0 \u0995\u09B0\u09BE \u09B9\u09AC\u09C7\u0964\n- \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09B0\u09C7\u09AB\u09BE\u09B0\u09C7\u09A8\u09CD\u09B8\u09C7 \u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8 \u09A8\u09AE\u09CD\u09AC\u09B0 \u0989\u09B2\u09CD\u09B2\u09C7\u0996 \u0995\u09B0\u09C1\u09A8\u0964", notes: "\u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u099C \u0995\u09B0\u09A4\u09C7 \u09AA\u09C7\u09B0\u09C7 \u0986\u09AE\u09B0\u09BE \u0986\u09A8\u09A8\u09CD\u09A6\u09BF\u09A4\u0964" }, id: "d7", type: "invoice", number: "INV-2026-004", status: "unpaid", language: "bn", currency: "BDT", issueDate: ago(2), dueDate: addDaysISO(today, 12), projectTitle: "\u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09B8\u09CD\u099F\u09CD\u09B0\u09CD\u09AF\u09BE\u099F\u09C7\u099C\u09BF, \u099C\u09BE\u09A8\u09C1\u09AF\u09BC\u09BE\u09B0\u09BF", clientId: "CL-002", client: clientSnap(clients[1]), items: [item(4, 1, 2e4, "bn")], paymentMethodIds: ["pm_bkash"], createdAt: ts(2), updatedAt: ts(2) }),
      base({ id: "d9", type: "invoice", number: "INV-2026-005", status: "draft", language: "en", currency: "BDT", issueDate: today, dueDate: addDaysISO(today, 7), projectTitle: "Menu photo reels, January", clientId: "CL-004", client: clientSnap(clients[3]), items: [withDesc(item(0, 4, 3e3), "Short menu reels with captions.")], tax: { enabled: true, rate: 5, label: "VAT" }, terms: { paymentTerms: "Please pay within the due date shown above.", terms: "- Final files are delivered after full payment.\n- Please mention the invoice number as the payment reference.", notes: "Thank you for your business." }, paymentMethodIds: ["pm_bank", "pm_bkash"], createdAt: ts(0, 3), updatedAt: ts(0, 3) })
    ];
    const payments = [
      { id: "PAY-0001", invoiceId: "d4", invoiceNumber: "INV-2026-001", currency: "BDT", receiptId: "r1", clientId: "CL-001", date: ago(26), amount: 25e5, methodId: "pm_bank", methodLabel: "Bank Transfer", transactionId: "TRX-88213", reference: "INV-2026-001", notes: "Advance", reversed: false, createdAt: ts(26) },
      { id: "PAY-0002", invoiceId: "d4", invoiceNumber: "INV-2026-001", currency: "BDT", receiptId: "r2", clientId: "CL-001", date: ago(12), amount: 83e4, methodId: "pm_bkash", methodLabel: "bKash", transactionId: "BK7H2K9Q1", reference: "INV-2026-001", notes: "Final payment", reversed: false, createdAt: ts(12) },
      { id: "PAY-0003", invoiceId: "d5", invoiceNumber: "INV-2026-002", currency: "BDT", receiptId: "r3", clientId: "CL-001", date: ago(4), amount: 2e6, methodId: "pm_bank", methodLabel: "Bank Transfer", transactionId: "TRX-90544", reference: "INV-2026-002", notes: "Part payment", reversed: false, createdAt: ts(4) },
      { id: "PAY-0004", invoiceId: "d5", invoiceNumber: "INV-2026-002", currency: "BDT", receiptId: "r4", clientId: "CL-001", date: ago(3), amount: 23e5, methodId: "pm_bkash", methodLabel: "bKash", transactionId: "BK9X1M0Z7", reference: "INV-2026-002", notes: "", reversed: true, reversedAt: ts(2), reversedReason: "Entered by mistake: the client had not paid the balance yet", createdAt: ts(3) }
    ];
    const methodType = { pm_bank: "bank", pm_bkash: "bkash" };
    const receiptFor = (rid, num, pay, extra = {}) => {
      const inv = documents.find((d) => d.id === pay.invoiceId);
      const fig = receiptFigures(inv, payments.filter((p) => p.invoiceId === inv.id && (!p.reversed || p.id === pay.id)), pay);
      return {
        id: rid,
        type: "receipt",
        number: num,
        status: "issued",
        language: inv.language,
        bnNumerals: "bn",
        currency: inv.currency,
        issueDate: pay.date,
        paymentDate: pay.date,
        paymentId: pay.id,
        invoiceId: inv.id,
        invoiceNumber: inv.number,
        quotationNumber: inv.quotationNumber || null,
        clientId: inv.clientId,
        client: inv.client,
        projectTitle: inv.projectTitle,
        amount: pay.amount,
        payment: { id: pay.id, date: pay.date, method: pay.methodLabel, methodType: methodType[pay.methodId] || "", transactionId: pay.transactionId, reference: pay.reference },
        figures: fig,
        notes: "",
        snapshot: null,
        history: [],
        archived: false,
        createdAt: pay.createdAt,
        updatedAt: pay.createdAt,
        ...extra
      };
    };
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    documents.push(
      receiptFor("r1", `RC-${year}-001`, payments[0]),
      receiptFor("r2", `RC-${year}-002`, payments[1]),
      receiptFor("r3", `RC-${year}-003`, payments[2], { language: "bn" }),
      receiptFor("r4", `RC-${year}-004`, payments[3], { status: "void", voidReason: payments[3].reversedReason, voidedAt: payments[3].reversedAt })
    );
    const longItemsBn = [
      [0, 6, 3e3, "\u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09AD\u09BF\u09A1\u09BF\u0993\u09B0 \u099C\u09A8\u09CD\u09AF \u0995\u09BE\u099F\u09BF\u0982, \u0995\u09BE\u09B2\u09BE\u09B0 \u0995\u09BE\u09B0\u09C7\u0995\u09B6\u09A8, \u09B8\u09BE\u09AC\u099F\u09BE\u0987\u099F\u09C7\u09B2 (\u09AC\u09BE\u0982\u09B2\u09BE \u0993 English), \u09B8\u09BE\u0989\u09A8\u09CD\u09A1 \u09AC\u09CD\u09AF\u09BE\u09B2\u09BE\u09A8\u09CD\u09B8 \u098F\u09AC\u0982 \u09AC\u09CD\u09B0\u09CD\u09AF\u09BE\u09A8\u09CD\u09A1\u09C7\u09B0 \u09B2\u09CB\u0997\u09CB \u0985\u09CD\u09AF\u09BE\u09A8\u09BF\u09AE\u09C7\u09B6\u09A8 \u0985\u09A8\u09CD\u09A4\u09B0\u09CD\u09AD\u09C1\u0995\u09CD\u09A4\u0964"],
      [1, 3, 6500, "\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AC\u09C8\u09B6\u09BF\u09B7\u09CD\u099F\u09CD\u09AF \u09AC\u09CD\u09AF\u09BE\u0996\u09CD\u09AF\u09BE \u0995\u09B0\u09A4\u09C7 \u09E8\u09E6\u2013\u09E9\u09E6 \u09B8\u09C7\u0995\u09C7\u09A8\u09CD\u09A1\u09C7\u09B0 \u0985\u09CD\u09AF\u09BE\u09A8\u09BF\u09AE\u09C7\u099F\u09C7\u09A1 \u0987\u09A8\u09AB\u09CB\u0997\u09CD\u09B0\u09BE\u09AB\u09BF\u0995\u09CD\u09B8; \u09B8\u09CD\u099F\u09CB\u09B0\u09BF\u09AC\u09CB\u09B0\u09CD\u09A1 \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09A8\u09C7\u09B0 \u09AA\u09B0 \u0995\u09BE\u099C \u09B6\u09C1\u09B0\u09C1 \u09B9\u09AC\u09C7\u0964"],
      [2, 12, 1500, "\u09AB\u09C7\u09B8\u09AC\u09C1\u0995 \u0993 \u0987\u09A8\u09B8\u09CD\u099F\u09BE\u0997\u09CD\u09B0\u09BE\u09AE\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09AA\u09CB\u09B8\u09CD\u099F \u09A1\u09BF\u099C\u09BE\u0987\u09A8 \u2014 \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09A1\u09BF\u099C\u09BE\u0987\u09A8 \u09E7:\u09E7 \u0993 \u09EA:\u09EB \u09A6\u09C1\u0987 \u09AE\u09BE\u09AA\u09C7, \u09B8\u09AE\u09CD\u09AA\u09BE\u09A6\u09A8\u09AF\u09CB\u0997\u09CD\u09AF \u09AB\u09BE\u0987\u09B2\u09B8\u09B9\u0964"],
      [3, 2, 12e3, "\u0988\u09A6 \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09E9\u09E6 \u09B8\u09C7\u0995\u09C7\u09A8\u09CD\u09A1\u09C7\u09B0 \u09AC\u09BF\u099C\u09CD\u099E\u09BE\u09AA\u09A8: \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09AA\u09CD\u099F, \u09B6\u09C1\u099F\u09BF\u0982 \u09AA\u09B0\u09BF\u0995\u09B2\u09CD\u09AA\u09A8\u09BE, \u098F\u09A1\u09BF\u099F\u09BF\u0982 \u0993 \u09AE\u09BF\u0989\u099C\u09BF\u0995 \u09B2\u09BE\u0987\u09B8\u09C7\u09A8\u09CD\u09B8\u09BF\u0982 \u09B8\u09B9\u09BE\u09AF\u09BC\u09A4\u09BE\u0964"],
      [4, 2, 2e4, "\u09A6\u09C1\u0987 \u09AE\u09BE\u09B8\u09C7\u09B0 \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u0995\u09CD\u09AF\u09BE\u09B2\u09C7\u09A8\u09CD\u09A1\u09BE\u09B0, \u09B9\u09C1\u0995 \u0993 \u0995\u09CD\u09AF\u09BE\u09AA\u09B6\u09A8 \u09B2\u09C7\u0996\u09BE, \u09AA\u09CD\u09B0\u09A4\u09BF\u09AF\u09CB\u0997\u09C0 \u09AC\u09BF\u09B6\u09CD\u09B2\u09C7\u09B7\u09A3 \u098F\u09AC\u0982 \u09AE\u09BE\u09B8\u09BF\u0995 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F\u0964"],
      [5, 2, 25e3, "\u09AA\u09C7\u099C \u09AE\u09CD\u09AF\u09BE\u09A8\u09C7\u099C\u09AE\u09C7\u09A8\u09CD\u099F: \u09AA\u09CB\u09B8\u09CD\u099F \u09B6\u09BF\u09A1\u09BF\u0989\u09B2\u09BF\u0982, \u0995\u09AE\u09C7\u09A8\u09CD\u099F \u0993 \u0987\u09A8\u09AC\u0995\u09CD\u09B8\u09C7\u09B0 \u0989\u09A4\u09CD\u09A4\u09B0, \u09B8\u09BE\u09AA\u09CD\u09A4\u09BE\u09B9\u09BF\u0995 \u09AA\u09BE\u09B0\u09AB\u09B0\u09AE\u09CD\u09AF\u09BE\u09A8\u09CD\u09B8 \u09B8\u09BE\u09B0\u09B8\u0982\u0995\u09CD\u09B7\u09C7\u09AA\u0964"],
      [6, 5, 5e3, "\u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0 \u09A6\u09C7\u0996\u09BF\u09AF\u09BC\u09C7 \u0987\u0989\u099C\u09BF\u09B8\u09BF-\u09B8\u09CD\u099F\u09BE\u0987\u09B2\u09C7\u09B0 \u09AD\u09BF\u09A1\u09BF\u0993; \u09AE\u09A1\u09C7\u09B2 \u0993 \u09B2\u09CB\u0995\u09C7\u09B6\u09A8\u09C7\u09B0 \u0996\u09B0\u099A \u0986\u09B2\u09BE\u09A6\u09BE\u0964"],
      [7, 1, 35e3, "\u09AA\u09C2\u09B0\u09CD\u09A3\u09BE\u0999\u09CD\u0997 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09B6\u09A8: \u09AA\u09CD\u09B0\u09BF-\u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09B6\u09A8 \u09AE\u09BF\u099F\u09BF\u0982, \u098F\u0995 \u09A6\u09BF\u09A8\u09C7\u09B0 \u09B6\u09C1\u099F\u09BF\u0982, \u098F\u09A1\u09BF\u099F\u09BF\u0982, \u0995\u09BE\u09B2\u09BE\u09B0 \u0997\u09CD\u09B0\u09C7\u09A1\u09BF\u0982 \u0993 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF\u0964"],
      [0, 4, 3e3, "\u09B0\u09BF\u09B2\u09B8 \u0993 \u09B6\u09B0\u09CD\u099F\u09B8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u0989\u09B2\u09CD\u09B2\u09AE\u09CD\u09AC (\u09EF:\u09E7\u09EC) \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8, \u0995\u09CD\u09AF\u09BE\u09AA\u09B6\u09A8\u09B8\u09B9\u0964"],
      [2, 6, 1500, "\u09B8\u09CD\u099F\u09CB\u09B0\u09BF \u09A1\u09BF\u099C\u09BE\u0987\u09A8 \u09B8\u09C7\u099F \u2014 \u0985\u09AB\u09BE\u09B0, \u0995\u09BE\u0989\u09A8\u09CD\u099F\u09A1\u09BE\u0989\u09A8 \u0993 \u099F\u09C7\u09B8\u09CD\u099F\u09BF\u09AE\u09CB\u09A8\u09BF\u09AF\u09BC\u09BE\u09B2\u0964"],
      [1, 2, 6500, "\u09B2\u09CB\u0997\u09CB \u09B0\u09BF\u09AD\u09BF\u09B2 \u0993 \u0987\u09A8\u099F\u09CD\u09B0\u09CB/\u0986\u0989\u099F\u09CD\u09B0\u09CB \u0985\u09CD\u09AF\u09BE\u09A8\u09BF\u09AE\u09C7\u09B6\u09A8, \u09AC\u09CD\u09B0\u09CD\u09AF\u09BE\u09A8\u09CD\u09A1 \u0997\u09BE\u0987\u09A1\u09B2\u09BE\u0987\u09A8 \u0985\u09A8\u09C1\u09AF\u09BE\u09AF\u09BC\u09C0\u0964"],
      [4, 1, 2e4, "\u09B2\u099E\u09CD\u099A-\u09AA\u09B0\u09AC\u09B0\u09CD\u09A4\u09C0 \u098F\u0995 \u09AE\u09BE\u09B8\u09C7\u09B0 \u0995\u09CC\u09B6\u09B2 \u09AA\u09B0\u09CD\u09AF\u09BE\u09B2\u09CB\u099A\u09A8\u09BE \u0993 \u0989\u09A8\u09CD\u09A8\u09AF\u09BC\u09A8 \u09AA\u09B0\u09BF\u0995\u09B2\u09CD\u09AA\u09A8\u09BE\u0964"]
    ];
    documents.push(base({
      id: "d10",
      type: "quotation",
      number: `QT-${year}-005`,
      status: "sent",
      language: "bn",
      currency: "BDT",
      issueDate: ago(1),
      validUntil: addDaysISO(today, 14),
      sentAt: ts(1),
      projectTitle: "\u09B6\u09BE\u09AA\u09B2\u09BE \u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995\u09B8 \u2014 \u09AC\u09BE\u09B0\u09CD\u09B7\u09BF\u0995 \u09AC\u09CD\u09B0\u09CD\u09AF\u09BE\u09A8\u09CD\u09A1 \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8 \u09E8\u09E6\u09E8\u09ED (Brand Campaign)",
      clientId: "CL-002",
      client: clientSnap(clients[1]),
      items: longItemsBn.map(([i, q, r, d]) => withDesc(item(i, q, r, "bn"), d)),
      discount: { type: "percent", value: 5 },
      tax: { enabled: true, rate: 5, label: "\u09AD\u09CD\u09AF\u09BE\u099F" },
      project: {
        overview: "\u09B6\u09BE\u09AA\u09B2\u09BE \u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995\u09B8\u09C7\u09B0 \u09A8\u09A4\u09C1\u09A8 \u0985\u09B0\u09CD\u0997\u09BE\u09A8\u09BF\u0995 \u09AA\u09A3\u09CD\u09AF\u09C7\u09B0 \u09B2\u09BE\u0987\u09A8\u09C7\u09B0 \u099C\u09A8\u09CD\u09AF \u09AC\u099B\u09B0\u09AC\u09CD\u09AF\u09BE\u09AA\u09C0 \u098F\u0995\u099F\u09BF \u09B8\u09AE\u09A8\u09CD\u09AC\u09BF\u09A4 \u09AC\u09CD\u09B0\u09CD\u09AF\u09BE\u09A8\u09CD\u09A1 \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8\u0964 \u09B2\u0995\u09CD\u09B7\u09CD\u09AF \u09B9\u09B2\u09CB \u09AB\u09C7\u09B8\u09AC\u09C1\u0995, \u0987\u09A8\u09B8\u09CD\u099F\u09BE\u0997\u09CD\u09B0\u09BE\u09AE \u0993 \u0987\u0989\u099F\u09BF\u0989\u09AC\u09C7 \u09AC\u09CD\u09B0\u09CD\u09AF\u09BE\u09A8\u09CD\u09A1\u09C7\u09B0 \u09AA\u09B0\u09BF\u099A\u09BF\u09A4\u09BF \u09AC\u09BE\u09A1\u09BC\u09BE\u09A8\u09CB, \u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AE\u09BE\u09A7\u09CD\u09AF\u09AE\u09C7 \u0997\u09CD\u09B0\u09BE\u09B9\u0995\u09C7\u09B0 \u0986\u09B8\u09CD\u09A5\u09BE \u09A4\u09C8\u09B0\u09BF \u0995\u09B0\u09BE \u098F\u09AC\u0982 \u0985\u09A8\u09B2\u09BE\u0987\u09A8 \u0985\u09B0\u09CD\u09A1\u09BE\u09B0 \u09AC\u09C3\u09A6\u09CD\u09A7\u09BF \u0995\u09B0\u09BE\u0964 \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09AC\u09BE\u0982\u09B2\u09BE\u09AF\u09BC \u09A4\u09C8\u09B0\u09BF \u09B9\u09AC\u09C7; \u09AA\u09CD\u09B0\u09AF\u09BC\u09CB\u099C\u09A8\u09C7 English \u09B8\u09BE\u09AC\u099F\u09BE\u0987\u099F\u09C7\u09B2 \u09AF\u09C1\u0995\u09CD\u09A4 \u0995\u09B0\u09BE \u09B9\u09AC\u09C7\u0964",
        scope: "- \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8\u09C7\u09B0 \u09B8\u09C3\u099C\u09A8\u09B6\u09C0\u09B2 \u09A7\u09BE\u09B0\u09A3\u09BE \u0993 \u09AD\u09BF\u099C\u09CD\u09AF\u09C1\u09AF\u09BC\u09BE\u09B2 \u09B8\u09CD\u099F\u09BE\u0987\u09B2 \u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09A3\n- \u09AD\u09BF\u09A1\u09BF\u0993 \u098F\u09A1\u09BF\u099F\u09BF\u0982, \u09AE\u09CB\u09B6\u09A8 \u0997\u09CD\u09B0\u09BE\u09AB\u09BF\u0995\u09CD\u09B8 \u0993 \u09B8\u09CB\u09B6\u09CD\u09AF\u09BE\u09B2 \u09AE\u09BF\u09A1\u09BF\u09AF\u09BC\u09BE \u09A1\u09BF\u099C\u09BE\u0987\u09A8\n- \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u0995\u09CD\u09AF\u09BE\u09B2\u09C7\u09A8\u09CD\u09A1\u09BE\u09B0 \u0993 \u09AA\u09CB\u09B8\u09CD\u099F\u09BF\u0982 \u09AC\u09CD\u09AF\u09AC\u09B8\u09CD\u09A5\u09BE\u09AA\u09A8\u09BE\n- \u09AE\u09BE\u09B8\u09BF\u0995 \u09AA\u09BE\u09B0\u09AB\u09B0\u09AE\u09CD\u09AF\u09BE\u09A8\u09CD\u09B8 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F \u0993 \u09AA\u09B0\u09BE\u09AE\u09B0\u09CD\u09B6",
        deliverables: "- \u09E7\u09E6\u099F\u09BF \u09B8\u09AE\u09CD\u09AA\u09BE\u09A6\u09BF\u09A4 \u09AD\u09BF\u09A1\u09BF\u0993 (\u09E7\u09EC:\u09EF \u0993 \u09EF:\u09E7\u09EC)\n- \u09EB\u099F\u09BF \u09AE\u09CB\u09B6\u09A8 \u0997\u09CD\u09B0\u09BE\u09AB\u09BF\u0995\u09CD\u09B8 \u09AD\u09BF\u09A1\u09BF\u0993\n- \u09E7\u09EE\u099F\u09BF \u09AA\u09CB\u09B8\u09CD\u099F \u0993 \u09EC\u099F\u09BF \u09B8\u09CD\u099F\u09CB\u09B0\u09BF \u09A1\u09BF\u099C\u09BE\u0987\u09A8\n- \u09A6\u09C1\u0987 \u09AE\u09BE\u09B8\u09C7\u09B0 \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u0995\u09CD\u09AF\u09BE\u09B2\u09C7\u09A8\u09CD\u09A1\u09BE\u09B0",
        timeline: "\u09AA\u09CD\u09B0\u09A5\u09AE \u09AE\u09BE\u09B8\u09C7 \u09AA\u09B0\u09BF\u0995\u09B2\u09CD\u09AA\u09A8\u09BE \u0993 \u09AA\u09CD\u09B0\u09A5\u09AE \u09A7\u09BE\u09AA\u09C7\u09B0 \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F; \u09A6\u09CD\u09AC\u09BF\u09A4\u09C0\u09AF\u09BC \u0993 \u09A4\u09C3\u09A4\u09C0\u09AF\u09BC \u09AE\u09BE\u09B8\u09C7 \u09A8\u09BF\u09AF\u09BC\u09AE\u09BF\u09A4 \u09AA\u09CD\u09B0\u0995\u09BE\u09B6; \u099A\u09A4\u09C1\u09B0\u09CD\u09A5 \u09AE\u09BE\u09B8\u09C7 \u09AA\u09B0\u09CD\u09AF\u09BE\u09B2\u09CB\u099A\u09A8\u09BE \u0993 \u09AA\u09B0\u09AC\u09B0\u09CD\u09A4\u09C0 \u09AA\u09B0\u09BF\u0995\u09B2\u09CD\u09AA\u09A8\u09BE\u0964",
        milestones: "- \u09B8\u09AA\u09CD\u09A4\u09BE\u09B9 \u09E7: \u09AC\u09CD\u09B0\u09BF\u09AB, \u09AE\u09C1\u09A1 \u09AC\u09CB\u09B0\u09CD\u09A1 \u0993 \u09B8\u09CD\u0995\u09CD\u09B0\u09BF\u09AA\u09CD\u099F \u0985\u09A8\u09C1\u09AE\u09CB\u09A6\u09A8\n- \u09B8\u09AA\u09CD\u09A4\u09BE\u09B9 \u09E9: \u09AA\u09CD\u09B0\u09A5\u09AE \u09AD\u09BF\u09A1\u09BF\u0993 \u09B8\u09C7\u099F \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF\n- \u09B8\u09AA\u09CD\u09A4\u09BE\u09B9 \u09EC: \u0988\u09A6 \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8 \u09AC\u09BF\u099C\u09CD\u099E\u09BE\u09AA\u09A8\n- \u09B8\u09AA\u09CD\u09A4\u09BE\u09B9 \u09E7\u09E8: \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09B0\u09BF\u09AA\u09CB\u09B0\u09CD\u099F"
      },
      terms: {
        ...BN_TERMS,
        terms: BN_TERMS.terms + "\n- \u0995\u09CD\u09B2\u09BE\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u099B\u09AC\u09BF, \u09AB\u09C1\u099F\u09C7\u099C \u0993 \u09A4\u09A5\u09CD\u09AF\u09C7\u09B0 \u09A8\u09BF\u09B0\u09CD\u09AD\u09C1\u09B2\u09A4\u09BE\u09B0 \u09A6\u09BE\u09AF\u09BC \u0995\u09CD\u09B2\u09BE\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09C7\u09B0\u0964\n- \u0995\u09BE\u099C\u09C7\u09B0 \u09AE\u09BE\u099D\u09AA\u09A5\u09C7 \u09AA\u09B0\u09BF\u09A7\u09BF \u09AA\u09B0\u09BF\u09AC\u09B0\u09CD\u09A4\u09A8 \u09B9\u09B2\u09C7 \u09B8\u09AE\u09AF\u09BC\u09B8\u09C2\u099A\u09BF \u0993 \u09AE\u09C2\u09B2\u09CD\u09AF \u09AA\u09C1\u09A8\u09B0\u09CD\u09A8\u09BF\u09B0\u09CD\u09A7\u09BE\u09B0\u09A3 \u0995\u09B0\u09BE \u09B9\u09AC\u09C7\u0964\n- \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09AB\u09BE\u0987\u09B2\u09C7\u09B0 \u09AC\u09CD\u09AF\u09AC\u09B9\u09BE\u09B0\u09B8\u09CD\u09AC\u09A4\u09CD\u09AC \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AA\u09B0 \u0995\u09CD\u09B2\u09BE\u09AF\u09BC\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u0995\u09BE\u099B\u09C7 \u09B9\u09B8\u09CD\u09A4\u09BE\u09A8\u09CD\u09A4\u09B0\u09BF\u09A4 \u09B9\u09AC\u09C7; \u09AA\u09CB\u09B0\u09CD\u099F\u09AB\u09CB\u09B2\u09BF\u0993\u09A4\u09C7 \u0995\u09BE\u099C\u099F\u09BF \u09A6\u09C7\u0996\u09BE\u09A8\u09CB\u09B0 \u0985\u09A7\u09BF\u0995\u09BE\u09B0 \u09B8\u0982\u09B0\u0995\u09CD\u09B7\u09BF\u09A4\u0964"
      },
      paymentMethodIds: ["pm_bkash", "pm_bank"],
      createdAt: ts(2),
      updatedAt: ts(1)
    }));
    const mixedItems = [
      ["Talking Head Video Editing", "Interview cuts \u2014 \u09AC\u09BE\u0982\u09B2\u09BE \u09B8\u09BE\u09AC\u099F\u09BE\u0987\u099F\u09C7\u09B2\u09B8\u09B9, 60\u201390 sec each.", 6, "Video", 3e3],
      ["Motion Graphics", "Lower thirds, title cards \u0993 animated price tags.", 3, "Video", 6500],
      ["Social Media Content Design", "Facebook/Instagram posts, 1:1 + 4:5 \u2014 \u0985\u09AB\u09BE\u09B0 \u0993 \u09AA\u09CD\u09B0\u09CB\u09A1\u09BE\u0995\u09CD\u099F \u09B9\u09BE\u0987\u09B2\u09BE\u0987\u099F\u0964", 15, "Design", 1500],
      ["Video Advertisement", "30-sec Boosted ad, \u09A6\u09C1\u0987\u099F\u09BF \u09AD\u09BE\u09B0\u09CD\u09B8\u09A8 (A/B test)\u0964", 2, "Video", 12e3],
      ["Content Strategy", "Monthly calendar, hooks, \u0995\u09CD\u09AF\u09BE\u09AA\u09B6\u09A8 \u09B0\u09BE\u0987\u099F\u09BF\u0982\u0964", 1, "Month", 2e4],
      ["Social Media Management", "Scheduling, inbox replies, weekly report \u2014 \u09E8\u09EA \u0998\u09A3\u09CD\u099F\u09BE\u09B0 \u09AE\u09A7\u09CD\u09AF\u09C7 \u09B0\u09BF\u09AA\u09CD\u09B2\u09BE\u0987\u0964", 1, "Month", 25e3],
      ["UGC / Product Presentation", "Creator-style unboxing \u0993 \u09B0\u09BF\u09AD\u09BF\u0989 \u09AD\u09BF\u09A1\u09BF\u0993\u0964", 4, "Video", 5e3],
      ["Thumbnail Design", "YouTube thumbnails, \u09AC\u09BE\u0982\u09B2\u09BE \u099F\u09BE\u0987\u099F\u09C7\u09B2 \u099F\u09BE\u0987\u09AA\u09CB\u0997\u09CD\u09B0\u09BE\u09AB\u09BF\u0964", 10, "Design", 800],
      ["Reels Versions", "9:16 cut-downs with captions \u2014 \u09AA\u09CD\u09B0\u09A4\u09BF\u099F\u09BF \u09E7\u09EB\u2013\u09E9\u09E6 \u09B8\u09C7\u0995\u09C7\u09A8\u09CD\u09A1\u0964", 8, "Video", 1800],
      ["Colour Grading", "Consistent brand look across all videos\u0964", 6, "Video", 1200],
      ["Sound Design", "Music licensing support, noise clean-up \u0993 mixing\u0964", 6, "Video", 1e3],
      ["Story Templates", "Editable Canva templates \u2014 \u09AC\u09BE\u0982\u09B2\u09BE \u0993 English \u09A6\u09C1\u0987 \u09AD\u09BE\u09B7\u09BE\u09AF\u09BC\u0964", 6, "Design", 1500],
      ["Campaign Report", "Reach, engagement \u0993 sales summary with recommendations\u0964", 1, "Project", 6e3],
      ["Revision Hours", "Extra revision requests beyond two rounds \u2014 \u0998\u09A3\u09CD\u099F\u09BE\u09AD\u09BF\u09A4\u09CD\u09A4\u09BF\u0995\u0964", 5, "Hour", 1500]
    ];
    documents.push(base({
      issuedAt: ts(5),
      id: "d11",
      type: "invoice",
      number: `INV-${year}-006`,
      status: "sent",
      sentAt: ts(5),
      language: "en",
      currency: "BDT",
      issueDate: ago(5),
      dueDate: addDaysISO(today, 9),
      projectTitle: "Shapla Organics \u2014 Eid campaign (\u0988\u09A6 \u0995\u09CD\u09AF\u09BE\u09AE\u09CD\u09AA\u09C7\u0987\u09A8) full package",
      clientId: "CL-002",
      client: clientSnap(clients[1]),
      items: mixedItems.map(([name, description, quantity, unit, rate], i) => ({ id: "itm" + i, serviceId: null, name, description, quantity, unit, unitPrice: rate * 100, discount: null })),
      discount: { type: "fixed", value: 5e5 },
      project: { overview: "Full Eid campaign package for Shapla Organics: video, design and page management. \u09B8\u09AC \u0995\u09A8\u099F\u09C7\u09A8\u09CD\u099F \u09AC\u09BE\u0982\u09B2\u09BE \u0993 English \u09A6\u09C1\u0987 \u09AD\u09BE\u09B7\u09BE\u09AF\u09BC \u09A4\u09C8\u09B0\u09BF\u0964" },
      terms: {
        paymentTerms: "Please pay the balance by the due date. \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09B0\u09C7\u09AB\u09BE\u09B0\u09C7\u09A8\u09CD\u09B8\u09C7 \u0987\u09A8\u09AD\u09AF\u09BC\u09C7\u09B8 \u09A8\u09AE\u09CD\u09AC\u09B0 \u09B2\u09BF\u0996\u09C1\u09A8\u0964",
        terms: "- Final files are delivered after full payment. \u09B8\u09AE\u09CD\u09AA\u09C2\u09B0\u09CD\u09A3 \u09AA\u09C7\u09AE\u09C7\u09A8\u09CD\u099F\u09C7\u09B0 \u09AA\u09B0 \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09AB\u09BE\u0987\u09B2 \u09A6\u09C7\u0993\u09AF\u09BC\u09BE \u09B9\u09AC\u09C7\u0964\n- Late payments may delay the next month's schedule.",
        notes: "Thank you \u2014 \u0986\u09AA\u09A8\u09BE\u09B0 \u09B8\u09BE\u09A5\u09C7 \u0995\u09BE\u099C \u0995\u09B0\u09A4\u09C7 \u09AA\u09C7\u09B0\u09C7 \u09AD\u09BE\u09B2\u09CB \u09B2\u09BE\u0997\u099B\u09C7\u0964"
      },
      paymentMethodIds: ["pm_bkash", "pm_bank"],
      createdAt: ts(5),
      updatedAt: ts(1)
    }));
    const pay5 = { id: "PAY-0005", invoiceId: "d11", invoiceNumber: `INV-${year}-006`, currency: "BDT", receiptId: "r5", clientId: "CL-002", date: ago(1), amount: 1e7, methodId: "pm_bkash", methodLabel: "bKash", transactionId: "BKQ4M8T2ZX", reference: `INV-${year}-006`, notes: "Advance", reversed: false, createdAt: ts(1) };
    payments.push(pay5);
    documents.push(receiptFor("r5", `RC-${year}-005`, pay5, { notes: "Advance received for the Eid campaign. \u09AC\u09BE\u0995\u09BF \u099F\u09BE\u0995\u09BE \u099A\u09C2\u09A1\u09BC\u09BE\u09A8\u09CD\u09A4 \u09A1\u09C7\u09B2\u09BF\u09AD\u09BE\u09B0\u09BF\u09B0 \u09B8\u09AE\u09AF\u09BC \u09AA\u09B0\u09BF\u09B6\u09CB\u09A7\u09AF\u09CB\u0997\u09CD\u09AF\u0964" }));
    const settingVal = (k) => settings.find((x) => x.key === k).value;
    const freeze = (d) => ({
      profile: { ...settingVal("profile") },
      template: JSON.parse(JSON.stringify(settingVal("templates")[d.type])),
      paymentMethods: settingVal("paymentMethods").filter((m) => (d.paymentMethodIds || []).includes(m.id)),
      prefs: { dateFormat: settingVal("preferences").dateFormat, bnTitles: settingVal("preferences").bnTitles },
      templateVersion: TEMPLATE_VERSION,
      client: d.client ? { ...d.client } : null,
      language: d.language,
      currency: d.currency,
      ...d.type === "receipt" ? { figures: d.figures } : { totals: documentTotals(d) },
      frozenAt: d.updatedAt
    });
    for (const d of documents) if (d.status !== "draft") d.snapshot = freeze(d);
    const audit = [
      [34, "Quotation QT-2026-001 created"],
      [30, "Quotation QT-2026-001 approved"],
      [29, "Invoice INV-2026-001 issued from QT-2026-001"],
      [26, "Payment PAY-0001 recorded for INV-2026-001"],
      [12, "Payment PAY-0002 recorded \u2014 INV-2026-001 fully paid"],
      [10, "Invoice INV-2026-002 issued"],
      [4, "Payment PAY-0003 recorded for INV-2026-002"],
      [3, "Quotation QT-2026-002 sent"],
      [3, "Payment PAY-0004 recorded for INV-2026-002"],
      [2, "Payment PAY-0004 reversed: entered by mistake"],
      [2, "Invoice INV-2026-004 issued"],
      [5, "Invoice INV-2026-006 issued"],
      [1, "Quotation QT-2026-005 sent"],
      [1, "Payment PAY-0005 recorded for INV-2026-006"],
      [1, "Quotation QT-2026-004 approved"],
      [0, "Quotation QT-2026-003 saved as draft"]
    ].map(([d, label], i) => ({ seq: i + 1, at: ts(d, 1), action: "sample", label }));
    const counters = [
      { key: `num:quotation:${(/* @__PURE__ */ new Date()).getFullYear()}`, value: 5 },
      { key: `num:invoice:${(/* @__PURE__ */ new Date()).getFullYear()}`, value: 6 },
      { key: `num:receipt:${(/* @__PURE__ */ new Date()).getFullYear()}`, value: 5 },
      { key: "id:CL", value: 4 },
      { key: "id:SV", value: 8 },
      { key: "id:PAY", value: 5 }
    ];
    const data = { settings: settings.map((s) => ({ ...s, updatedAt: now })), clients, services, documents, payments, counters, audit };
    await transaction(STORES, "readwrite", async (tx) => {
      for (const s of STORES) {
        const store = tx.objectStore(s);
        await req(store.clear());
        for (const row of data[s] || []) await req(store.put(row));
      }
    });
  }

  // js/app.js
  var NAV = [
    { group: "Workspace" },
    { path: "/dashboard", label: "Overview", icon: "dashboard" },
    { path: "/quotations", label: "Quotations", icon: "quotation" },
    { path: "/invoices", label: "Invoices", icon: "invoice" },
    { path: "/payments", label: "Payments & Receipts", icon: "payment" },
    { group: "Library" },
    { path: "/clients", label: "Clients", icon: "clients" },
    { path: "/services", label: "Services", icon: "services" },
    { path: "/history", label: "Document History", icon: "history" },
    { group: "System" },
    { path: "/settings", label: "Settings", icon: "settings" },
    { path: "/backup", label: "Backup & Restore", icon: "backup" }
  ];
  var LS_SIDEBAR = "bds.sidebarCollapsed";
  function shell() {
    const collapsed = localStorage.getItem(LS_SIDEBAR) === "1";
    return html`
  <div class="app ${collapsed ? "sidebar-collapsed" : ""}" id="app">
    <aside class="sidebar" aria-label="Main navigation">
      <div class="brand">
        <div class="brand-mark" id="brand-mark">ZN</div>
        <div class="brand-text">
          <div class="brand-name" id="brand-name">Zubayya Nowsin</div>
          <div class="brand-sub">Business Document Studio</div>
        </div>
      </div>
      <nav class="nav">
        ${NAV.map((n) => n.group ? html`<div class="nav-label">${n.group}</div>` : html`<a href="#${n.path}" data-path="${n.path}" title="${n.label}">${icon(n.icon)}<span>${n.label}</span></a>`)}
      </nav>
      <div class="sidebar-foot">
        <div class="storage-status" id="storage-status" title="Where your data is saved">
          <span class="storage-dot"></span><span class="storage-text">Checking storage…</span>
        </div>
        <button type="button" class="btn btn-ghost btn-sm collapse-btn" id="collapse-btn" style="width:100%;justify-content:flex-start" aria-label="Collapse sidebar">
          ${icon("sidebar")}<span class="storage-text">Collapse sidebar</span>
        </button>
      </div>
    </aside>
    <div class="nav-scrim" id="nav-scrim"></div>
    <div class="main">
      <header class="topbar">
        <button type="button" class="btn btn-ghost btn-icon menu-btn" id="menu-btn" aria-label="Open navigation">${icon("menu")}</button>
        <div class="topbar-title" id="topbar-title">Overview</div>
        <div class="topbar-spacer"></div>
        <span class="badge badge-warning hidden" id="offline-badge">${icon("wifiOff")} Offline — everything still works</span>
        <a class="btn btn-primary btn-sm" href="#/quotations/new">${icon("plus")}<span class="hide-sm">New quotation</span></a>
      </header>
      <main class="content" id="view" tabindex="-1"></main>
    </div>
  </div>`;
  }
  function registerRoutes() {
    addRoute("/dashboard", render2, { path: "/dashboard", title: "Overview" });
    addRoute("/settings/:tab?", render8, { path: "/settings", title: "Settings" });
    addRoute("/backup", render9, { path: "/backup", title: "Backup & Restore" });
    addRoute("/quotations/:id?", render13, { path: "/quotations", title: "Quotations" });
    addRoute("/invoices/:id?", render14, { path: "/invoices", title: "Invoices" });
    addRoute("/payments/:id?", render15, { path: "/payments", title: "Payments & Receipts" });
    addRoute("/receipts/:id", renderReceipt, { path: "/payments", title: "Payment receipt" });
    addRoute("/clients/:id?", render11, { path: "/clients", title: "Clients" });
    addRoute("/services/:id?", render12, { path: "/services", title: "Services" });
    addRoute("/history/:id?", render10, { path: "/history", title: "Document History" });
  }
  async function refreshBrand() {
    const p = await getProfile();
    const name = p.brandName || p.fullName || "Business Document Studio";
    $("#brand-name").textContent = name;
    const mark = $("#brand-mark");
    if (p.logo) mount(mark, html`<img src="${p.logo}" alt="">`);
    else mark.textContent = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "BD";
    document.title = `${name} \u2014 Business Document Studio`;
  }
  function formatBytes(n) {
    if (n == null) return "";
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
    return `${(n / 1024 / 1024).toFixed(1)} MB`;
  }
  async function refreshStorage() {
    const el2 = $("#storage-status");
    if (!el2) return;
    const s = await storageStatus();
    const last = await getSetting("lastBackupAt", null);
    const days = last ? Math.floor((Date.now() - new Date(last).getTime()) / 864e5) : null;
    const dot = el2.querySelector(".storage-dot");
    dot.className = "storage-dot" + (days === null || days > 7 ? " warn" : "");
    const parts = [`Saved on this device${s.usage != null ? " \xB7 " + formatBytes(s.usage) : ""}`];
    parts.push(last ? `Last backup ${days === 0 ? "today" : days + " d ago"}` : "No backup yet");
    el2.querySelector(".storage-text").innerHTML = parts.map((x) => `<div>${x}</div>`).join("");
    el2.title = `Data is stored in this browser's IndexedDB${s.persisted ? " (persistent storage granted)" : ""}. Make regular backups from Backup & Restore.`;
  }
  function bindShell() {
    const app = $("#app");
    $("#collapse-btn").addEventListener("click", () => {
      app.classList.toggle("sidebar-collapsed");
      localStorage.setItem(LS_SIDEBAR, app.classList.contains("sidebar-collapsed") ? "1" : "0");
    });
    $("#menu-btn").addEventListener("click", () => app.classList.add("nav-open"));
    $("#nav-scrim").addEventListener("click", () => app.classList.remove("nav-open"));
    on(app, "click", ".nav a", () => app.classList.remove("nav-open"));
    const setOnline = () => $("#offline-badge").classList.toggle("hidden", navigator.onLine);
    window.addEventListener("online", setOnline);
    window.addEventListener("offline", setOnline);
    setOnline();
    setNavigateHandler((meta) => {
      $("#topbar-title").textContent = meta.title || "";
      document.querySelectorAll(".nav a").forEach((a) => {
        const active = a.dataset.path === meta.path;
        a.classList.toggle("active", active);
        if (active) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
      });
    });
    onChange((store, key) => {
      if (store === "settings" && key === "profile") refreshBrand();
      refreshStorage();
    });
  }
  function registerServiceWorker() {
    if (!/^https?:$/.test(location.protocol) || window.BDS_PREVIEW) return;
    const link = document.createElement("link");
    link.rel = "manifest";
    link.href = "manifest.webmanifest";
    document.head.appendChild(link);
    if ("serviceWorker" in navigator && !window.BDS_PREVIEW) {
      navigator.serviceWorker.register("service-worker.js").catch((e) => console.warn("Offline cache not registered:", e.message));
    }
  }
  function previewBanner() {
    const bar = document.createElement("div");
    bar.className = "preview-bar";
    bar.innerHTML = `<span><strong>Preview copy</strong> with fictional sample data. ${window.BDS_MEMORY_ONLY ? "Changes last until you reload (this preview frame blocks browser storage)." : "Changes are kept in this browser only."}</span>
    <span class="row" style="gap:8px">
      <button type="button" class="btn btn-sm" data-pv="reset">Reload sample data</button>
      <button type="button" class="btn btn-sm" data-pv="fresh">Start empty with setup wizard</button>
    </span>`;
    document.querySelector(".main").prepend(bar);
    bar.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-pv]");
      if (!b) return;
      if (b.dataset.pv === "reset") {
        sessionStorage.removeItem("bds.freshStart");
        await seedSampleData();
      } else {
        sessionStorage.setItem("bds.freshStart", "1");
        await clearAllStores();
      }
      location.hash = "#/dashboard";
      location.reload();
    });
  }
  async function boot() {
    const root = document.getElementById("root");
    try {
      await openDB();
    } catch (err) {
      mount(root, html`<div class="fullpage"><div class="card card-pad" style="max-width:520px">
      <h2>Storage is not available</h2>
      <p class="muted" style="margin-top:8px">${err.message}</p>
      <p class="muted">Open the app in Google Chrome or Microsoft Edge, and make sure the browser is not in private or guest mode.</p>
    </div></div>`);
      return;
    }
    registerServiceWorker();
    if (window.BDS_PREVIEW && !await isSetupComplete() && sessionStorage.getItem("bds.freshStart") !== "1") {
      await seedSampleData();
    }
    if (!await isSetupComplete()) {
      await run(root);
    }
    mount(root, shell());
    if (window.BDS_PREVIEW) previewBanner();
    registerRoutes();
    bindShell();
    await refreshBrand();
    refreshStorage();
    startRouter();
    window.BDS_VERSION = APP_VERSION;
  }
  window.addEventListener("unhandledrejection", (e) => {
    console.error(e.reason);
    toast("Something went wrong: " + (e.reason && e.reason.message ? e.reason.message : "unknown error"), "error");
  });
  boot();
})();
//# sourceMappingURL=app.js.map
