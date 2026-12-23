"use client";

// Owner account: switch free push notifications on/off for this device (free stage, layer 2).
import { useCallback, useEffect, useState } from "react";
import { ownerPushTexts, pushSupport, urlBase64ToUint8Array, type PushSupport } from "@/lib/ownerPush";

type Props = { lang: string };
type Config = { enabled: boolean; publicKey: string | null; devices: number };

const SW_URL = "/owner-sw.js";

const button: React.CSSProperties = {
  minHeight: 44,
  padding: "0 16px",
  borderRadius: 10,
  border: "1px solid rgba(255,255,255,0.18)",
  background: "rgba(255,255,255,0.06)",
  color: "inherit",
  fontWeight: 700,
  cursor: "pointer",
};
const primary: React.CSSProperties = { ...button, background: "#1f7a4d", borderColor: "#1f7a4d", color: "#fff" };

function detectSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return pushSupport({
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints,
    standalone: Boolean(nav.standalone) || window.matchMedia?.("(display-mode: standalone)").matches === true,
    hasServiceWorker: "serviceWorker" in nav,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
  });
}

export function OwnerPushCard({ lang }: Props) {
  const t = ownerPushTexts(lang);
  const [support, setSupport] = useState<PushSupport>("unsupported");
  const [config, setConfig] = useState<Config | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const s = detectSupport();
    setSupport(s);
    try {
      const res = await fetch("/api/owner/push", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setConfig({ enabled: data.enabled === true, publicKey: data.public_key || null, devices: Number(data.devices) || 0 });
      } else {
        setConfig({ enabled: false, publicKey: null, devices: 0 });
      }
    } catch {
      setConfig({ enabled: false, publicKey: null, devices: 0 });
    }
    if (s === "supported") {
      try {
        const reg = await navigator.serviceWorker.getRegistration(SW_URL);
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        setEndpoint(sub?.endpoint ?? null);
      } catch {
        setEndpoint(null);
      }
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function enable() {
    if (!config?.publicKey) return;
    setBusy(true);
    setNote("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNote(t.denied);
        return;
      }
      const reg = await navigator.serviceWorker.register(SW_URL, { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.publicKey) as BufferSource,
        }));
      const res = await fetch("/api/owner/push", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), lang }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setNote(data?.error === "too_many_devices" ? t.tooMany : t.error);
        return;
      }
      setEndpoint(sub.endpoint);
      setConfig({ ...config, devices: Number(data.devices) || config.devices + 1 });
    } catch {
      setNote(t.error);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setNote("");
    try {
      const reg = await navigator.serviceWorker.getRegistration(SW_URL);
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const ep = sub?.endpoint ?? endpoint;
      if (sub) await sub.unsubscribe().catch(() => false);
      if (ep) {
        const res = await fetch("/api/owner/push", {
          method: "DELETE",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ endpoint: ep }),
        });
        const data = await res.json().catch(() => null);
        if (config && data?.ok) setConfig({ ...config, devices: Number(data.devices) || 0 });
      }
      setEndpoint(null);
    } catch {
      setNote(t.error);
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setNote("");
    try {
      const res = await fetch("/api/owner/push/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lang }),
      });
      const data = await res.json().catch(() => null);
      setNote(res.ok && data?.ok ? t.testSent : t.error);
    } catch {
      setNote(t.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="owner-push" className="card" style={{ marginTop: 18, padding: 18 }}>
      <h2 style={{ margin: 0, fontSize: 20 }}>{t.title}</h2>
      <p style={{ opacity: 0.8 }}>{t.intro}</p>

      {config && !config.enabled ? <p>{t.notConfigured}</p> : null}

      {config?.enabled && support === "ios_add_to_home_screen" ? (
        <div>
          <p>{t.iosIntro}</p>
          <ol style={{ paddingLeft: 20 }}>
            {t.iosSteps.map((step) => (
              <li key={step} style={{ marginBottom: 4 }}>
                {step}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {config?.enabled && support === "ios_too_old" ? <p>{t.iosOld}</p> : null}
      {config?.enabled && support === "unsupported" ? <p>{t.unsupported}</p> : null}

      {config?.enabled && support === "supported" ? (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          {endpoint ? (
            <>
              <span style={{ fontWeight: 700 }}>{t.on}</span>
              <button type="button" style={button} disabled={busy} onClick={test}>
                {busy ? t.working : t.test}
              </button>
              <button type="button" style={button} disabled={busy} onClick={disable}>
                {t.disable}
              </button>
            </>
          ) : (
            <button type="button" style={primary} disabled={busy} onClick={enable}>
              {busy ? t.working : t.enable}
            </button>
          )}
        </div>
      ) : null}

      {config?.enabled && config.devices > 0 ? <p style={{ opacity: 0.7, marginTop: 10 }}>{t.devices(config.devices)}</p> : null}
      {note ? (
        <p role="status" style={{ marginTop: 10, padding: 10, borderRadius: 10, background: "rgba(255,255,255,0.06)" }}>
          {note}
        </p>
      ) : null}
    </section>
  );
}
