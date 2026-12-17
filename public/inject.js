(function () {
  if (window.nopewallet) return;
  const WALLET_POPUP_ORIGIN = "https://nopewallet.com";
  const POPUP_FEATURES = "width=480,height=780";
  const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;

  function genId() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  let popup = null;
  let popupOrigin = WALLET_POPUP_ORIGIN;
  let pending = new Map();
  let popupReady = false;
  let readyResolvers = [];

function ensurePopup() {
  if (popup && !popup.closed) {
    // Popup is open, just reuse it
    return popup;
  }
  // Popup is not open, open a new one
  popupReady = false;
  popup = window.open(WALLET_POPUP_ORIGIN, "nopewallet-popup", POPUP_FEATURES);
  return popup;
}

  function waitForPopupReady() {
    if (popupReady) return Promise.resolve();
    return new Promise((resolve) => {
      readyResolvers.push(resolve);
    });
  }

  window.addEventListener("message", (ev) => {
    if (!ev.origin || ev.origin !== popupOrigin) return;
    const data = ev.data;
    if (!data || !data.type) return;

    if (data.type === "NOPE_RESPONSE" && data.id) {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      clearTimeout(entry.timer);
      if (data.ok) entry.resolve(data.result);
      else entry.reject(new Error(data.error || "nopewallet: request rejected"));
    } else if (data.type === "NOPE_READY") {
      popupReady = true;
      readyResolvers.forEach((r) => r());
      readyResolvers = [];
    }
  });

  async function request(payload, opts = {}) {
    const id = genId();
    const timeoutMs = opts.timeout || REQUEST_TIMEOUT_MS;
    const p = new Promise((resolve, reject) => {
      const pop = ensurePopup();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("nopewallet: request timeout"));
      }, timeoutMs);

      pending.set(id, { resolve, reject, timer });

      waitForPopupReady().then(() => {
        try {
          pop.postMessage({
            type: "NOPE_REQUEST",
            id,
            origin: location.origin,
            payload,
          }, "*");
        } catch (e) {
          clearTimeout(timer);
          pending.delete(id);
          reject(e);
        }
      });
    });

    return p;
  }

  const provider = {
    isNopeWallet: true,
    request: (args) => {
      if (!args || !args.method) return Promise.reject(new Error("nopewallet: invalid args"));
      return request({ method: args.method, params: args.params || {} });
    },
    signMessage: (message) =>
      request({ method: "signMessage", params: { message } }),
    getPublicKey: () => request({ method: "getPublicKey", params: {} }),
  };

  Object.defineProperty(window, "nopewallet", {
    configurable: true,
    enumerable: true,
    writable: false,
    value: provider,
  });
})();
