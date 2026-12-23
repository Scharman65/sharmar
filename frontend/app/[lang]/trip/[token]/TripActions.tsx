"use client";

import { useState } from "react";
import {
  TRIP_NOTE_MAX,
  isTripView,
  tripActions,
  tripErrorText,
  tripFeeText,
  tripStateText,
  tripTexts,
  type TripAction,
  type TripView,
} from "@/lib/tripConfirmation";

type Props = { lang: string; token: string; initial: TripView };

const button: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 48,
  padding: "0 18px",
  borderRadius: 10,
  border: "1px solid rgba(255,255,255,0.18)",
  background: "rgba(255,255,255,0.06)",
  color: "inherit",
  fontWeight: 700,
  cursor: "pointer",
};
const primary: React.CSSProperties = { ...button, background: "#1f7a4d", borderColor: "#1f7a4d", color: "#fff" };
const danger: React.CSSProperties = { ...button, background: "#a33a2b", borderColor: "#a33a2b", color: "#fff" };

export default function TripActions({ lang, token, initial }: Props) {
  const t = tripTexts(lang);
  const [view, setView] = useState<TripView>(initial);
  const [step, setStep] = useState<"buttons" | "problem" | "cancel">("buttons");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function send(action: TripAction) {
    setError("");
    if (action === "problem" && !note.trim()) {
      setError(tripErrorText(lang, "problem_note_required"));
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/trip/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(action === "problem" ? { action, note: note.trim() } : { action }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok === true && isTripView(data.data)) {
        setView(data.data);
        setStep("buttons");
        setNote("");
      } else {
        setError(tripErrorText(lang, data?.error));
      }
    } catch {
      setError(tripErrorText(lang, null));
    } finally {
      setBusy(false);
    }
  }

  const actions = tripActions(view);
  const state = tripStateText(view, lang);

  return (
    <div style={{ marginTop: 18 }}>
      {state ? (
        <p style={{ padding: 12, borderRadius: 10, background: "rgba(255,255,255,0.06)", fontWeight: 600 }}>{state}</p>
      ) : null}

      {step === "buttons" && actions.length > 0 ? (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
          {actions.includes("confirm") ? (
            <button type="button" style={primary} disabled={busy} onClick={() => send("confirm")}>
              {busy ? t.working : view.role === "owner" ? t.ownerConfirm : t.guestConfirm}
            </button>
          ) : null}
          {actions.includes("problem") ? (
            <button type="button" style={button} disabled={busy} onClick={() => { setError(""); setStep("problem"); }}>
              {t.ownerProblem}
            </button>
          ) : null}
          {actions.includes("cancel") ? (
            <button type="button" style={button} disabled={busy} onClick={() => { setError(""); setStep("cancel"); }}>
              {t.guestCancel}
            </button>
          ) : null}
        </div>
      ) : null}

      {step === "problem" ? (
        <div style={{ marginTop: 12 }}>
          <textarea
            value={note}
            maxLength={TRIP_NOTE_MAX}
            rows={4}
            placeholder={t.notePlaceholder}
            onChange={(e) => { setNote(e.target.value); setError(""); }}
            style={{ width: "100%", padding: 12, borderRadius: 10, font: "inherit", color: "inherit", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.18)" }}
          />
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" style={danger} disabled={busy} onClick={() => send("problem")}>
              {busy ? t.working : t.sendProblem}
            </button>
            <button type="button" style={button} disabled={busy} onClick={() => { setStep("buttons"); setError(""); }}>
              {t.back}
            </button>
          </div>
        </div>
      ) : null}

      {step === "cancel" ? (
        <div style={{ marginTop: 12 }}>
          <p style={{ fontWeight: 700 }}>{t.cancelWarning(tripFeeText(view))}</p>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 10 }}>
            <button type="button" style={danger} disabled={busy} onClick={() => send("cancel")}>
              {busy ? t.working : t.cancelYes}
            </button>
            <button type="button" style={button} disabled={busy} onClick={() => { setStep("buttons"); setError(""); }}>
              {t.back}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p role="alert" style={{ marginTop: 12, padding: 12, borderRadius: 10, border: "1px solid #a33a2b" }}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
