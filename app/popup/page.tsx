
"use client";

import React, { useEffect, useRef, useState } from "react";

const styles = `
body { font-family: Inter, system-ui, Arial; margin: 0; padding: 12px; }
.container { max-width: 420px; margin: 0 auto; }
.req { margin: 12px 0; padding: 12px; border: 1px solid #ddd; border-radius: 8px; }
.actions { display:flex; gap:8px; justify-content:flex-end; margin-top: 12px;}
button { padding: 8px 12px; border-radius:6px; border: none; cursor:pointer; }
.confirm { background: #074; color: #fff; }
.cancel { background: #eee; color: #000; }
`;

type NopeRequest = {
  id: string;
  origin: string;
  payload: {
    method?: string;
    params?: any;
    [key: string]: any;
  };
  [key: string]: any;
};

export default function PopupPage() {
  const [status, setStatus] = useState("Waiting for request...");
  const [request, setRequest] = useState<NopeRequest | null>(null);
  const openerWindow = useRef<Window | null>(null);
  const openerOrigin = useRef<string | null>(null);

  useEffect(() => {
    function handleMessage(ev: MessageEvent) {
      if (!ev.origin) return;
      const data = ev.data;
      if (!data || data.type !== "NOPE_REQUEST") return;

      setRequest(data);
      openerWindow.current = ev.source as Window;
      openerOrigin.current = ev.origin;
      setStatus("Request received — awaiting approval");
    }

    window.addEventListener("message", handleMessage);

    // Announce ready to opener
    if (window.opener && !window.opener.closed) {
      try {
        window.opener.postMessage({ type: "NOPE_READY" }, "*");
      } catch {}
    }

    return () => window.removeEventListener("message", handleMessage);
  }, []);

  async function handleMethod(method: string, params: any) {
    // Internal handler, if present
    // @ts-ignore
    if (window.__NOPE_INTERNAL__ && typeof window.__NOPE_INTERNAL__.handle === "function") {
      // @ts-ignore
      return await window.__NOPE_INTERNAL__.handle({ method, params });
    }
    throw new Error("method_not_implemented");
  }

  function respond(id: string, ok: boolean, result: any, error: string | null) {
    const payload = {
      type: "NOPE_RESPONSE",
      id,
      ok: !!ok,
      result: result === undefined ? null : result,
      error: error || null,
    };
    if (openerWindow.current && openerOrigin.current) {
      openerWindow.current.postMessage(payload, openerOrigin.current);
      setStatus(ok ? "Approved — response sent." : "Rejected — response sent.");
    } else {
      setStatus("No opener to reply to");
    }
    setRequest(null);
  }

  return (
    <>
      <style>{styles}</style>
      <div className="container">
        <h2>NopeWallet</h2>
        <div id="status">{status}</div>
        <div id="request-area">
          {request && (
            <div className="req">
              <div>
                <strong>Request from:</strong>{" "}
                <span id="origin">{request.origin}</span>
              </div>
              <div>
                <strong>Method:</strong>{" "}
                {request.payload.method || "unknown"}
              </div>
              <div style={{ marginTop: 8 }}>
                <strong>Params:</strong>
              </div>
              <pre style={{ whiteSpace: "pre-wrap", maxHeight: 240, overflow: "auto" }}>
                {JSON.stringify(request.payload.params || {}, null, 2)}
              </pre>
              <div className="actions">
                <button
                  className="cancel"
                  onClick={() => respond(request.id, false, null, "user_rejected")}
                >
                  Reject
                </button>
                <button
                  className="confirm"
                  onClick={async () => {
                    try {
                      const res = await handleMethod(
                        request.payload.method || "unknown",
                        request.payload.params || {}
                      );
                      respond(request.id, true, res, null);
                    } catch (e: any) {
                      respond(request.id, false, null, String(e?.message || e));
                    }
                  }}
                >
                  Approve
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
