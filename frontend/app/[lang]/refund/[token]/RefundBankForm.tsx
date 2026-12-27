"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { Lang } from "@/i18n";
import { normalizeIban, refundBankCopy, refundBankErrorText } from "@/lib/refundBank";

type Props = { lang: Lang; token: string };

const field: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,0.25)",
  borderRadius: 10,
  background: "rgba(255,255,255,0.06)",
  color: "inherit",
  font: "inherit",
  padding: "12px 14px",
  minHeight: 48,
};

const primary: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 48,
  padding: "0 22px",
  borderRadius: 10,
  border: "1px solid #1f7a4d",
  background: "#1f7a4d",
  color: "#fff",
  fontWeight: 700,
  cursor: "pointer",
};

// The account is kept only in this form's memory until it is sent; nothing is saved in the browser.
export default function RefundBankForm({ lang, token }: Props) {
  const c = refundBankCopy(lang);
  const [holder, setHolder] = useState("");
  const [iban, setIban] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [doneLast4, setDoneLast4] = useState<string | null>(null);
  const sending = useRef(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (sending.current) return;
    if (holder.trim().length < 2) return setError(refundBankErrorText("invalid_holder", lang));
    const clean = normalizeIban(iban);
    if (!clean) return setError(refundBankErrorText("invalid_iban", lang));
    if (!confirm) return setError(refundBankErrorText("confirm_required", lang));
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/refund-bank/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ holder: holder.trim(), iban: clean, confirm: true }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        setDoneLast4(String(data.ibanLast4 || clean.slice(-4)));
        setHolder("");
        setIban("");
      } else setError(refundBankErrorText(data?.code, lang));
    } catch {
      setError(refundBankErrorText(null, lang));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  if (doneLast4) {
    return (
      <section style={{ marginTop: 18 }} role="status">
        <p style={{ fontWeight: 700, lineHeight: 1.6 }}>{c.done(doneLast4)}</p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} style={{ marginTop: 18, display: "grid", gap: 16 }} autoComplete="off">
      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontWeight: 700 }}>{c.holder}</span>
        <input
          value={holder}
          onChange={(e) => {
            setHolder(e.target.value);
            setError("");
          }}
          autoComplete="name"
          maxLength={140}
          required
          style={field}
        />
        <span style={{ opacity: 0.7, fontSize: 14 }}>{c.holderHint}</span>
      </label>

      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontWeight: 700 }}>{c.iban}</span>
        <input
          value={iban}
          onChange={(e) => {
            setIban(e.target.value.toUpperCase());
            setError("");
          }}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          inputMode="text"
          maxLength={42}
          required
          style={{ ...field, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", letterSpacing: 1 }}
        />
        <span style={{ opacity: 0.7, fontSize: 14 }}>{c.ibanHint}</span>
      </label>

      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
        <input
          type="checkbox"
          checked={confirm}
          onChange={(e) => {
            setConfirm(e.target.checked);
            setError("");
          }}
          style={{ width: 20, height: 20, marginTop: 2, flex: "0 0 auto" }}
        />
        <span>{c.confirm}</span>
      </label>

      {error ? (
        <p role="alert" style={{ color: "#fca5a5", margin: 0 }}>
          {error}
        </p>
      ) : null}

      <div>
        <button type="submit" disabled={busy} style={{ ...primary, opacity: busy ? 0.6 : 1 }}>
          {c.submit}
        </button>
      </div>

      <div style={{ opacity: 0.8, fontSize: 14, lineHeight: 1.6 }}>
        <p style={{ margin: "0 0 6px" }}>{c.after}</p>
        <p style={{ margin: "0 0 6px" }}>{c.safety}</p>
        <p style={{ margin: 0 }}>
          {c.privacy} <Link href={`/${lang}/privacy`}>{c.privacyLink}</Link>
        </p>
      </div>
    </form>
  );
}
