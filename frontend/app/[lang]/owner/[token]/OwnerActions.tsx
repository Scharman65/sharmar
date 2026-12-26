"use client";

import { ownerErrorText } from "@/lib/ownerErrorText";
import { useState } from "react";

type Props = {
  lang: string;
  token: string;
  requestStatus: string | null;
  paymentStatus: string | null;
  bookingStatus: string | null;
};

type ActionName = "confirm" | "decline" | "refund";

function getText(lang: string) {
  if (lang === "ru") {
    return {
      confirm: "Одобрить",
      decline: "Отклонить",
      refund: "Сделать возврат",
      working: "Выполняется...",
      refresh: "Обновить страницу",
      success: "Действие выполнено успешно.",
      failed: "Не удалось выполнить действие.",
      cannotAct: "Для текущего состояния действие недоступно.",
    };
  }

  if (lang === "me") {
    return {
      confirm: "Odobri",
      decline: "Odbij",
      refund: "Pokreni refundaciju",
      working: "U toku...",
      refresh: "Osveži stranicu",
      success: "Akcija je uspješno izvršena.",
      failed: "Akciju nije moguće izvršiti.",
      cannotAct: "Akcija nije dostupna za trenutno stanje.",
    };
  }

  return {
    confirm: "Approve",
    decline: "Decline",
    refund: "Issue refund",
    working: "Processing...",
    refresh: "Refresh page",
    success: "Action completed successfully.",
    failed: "Could not complete the action.",
    cannotAct: "Action is not available for the current state.",
  };
}

export default function OwnerActions({ lang, token, requestStatus, bookingStatus }: Props) {
  const tr = getText(lang);
  const [busy, setBusy] = useState<ActionName | null>(null);
  const [message, setMessage] = useState<string>("");

  // ADR-0003 §4.2: the owner decides only on a request-mode booking that is waiting for them.
  // Refunds are made externally by the company (ADR-0002, ADR-0003 §8.3), never by the owner.
  const canConfirm = requestStatus === "pending_owner" && bookingStatus !== "expired";
  const canDecline = requestStatus === "pending_owner" && bookingStatus !== "expired";
  const canRefund = false;

  async function run(action: ActionName) {
    setMessage("");

    if (
      (action === "confirm" && !canConfirm) ||
      (action === "decline" && !canDecline) ||
      (action === "refund" && !canRefund)
    ) {
      setMessage(tr.cannotAct);
      return;
    }

    setBusy(action);

    try {
      const res = await fetch(`/api/owner-actions/${encodeURIComponent(token)}/${action}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({}),
      });

      const json = await res.json().catch(() => null);

      if (!res.ok || !json || json.ok !== true) {
        const upstreamError =
          json && typeof json === "object" && "reason" in json && typeof json.reason === "string"
            ? json.reason
            : json && typeof json === "object" && "error" in json && typeof json.error === "string"
              ? json.error
              : tr.failed;
        // Known codes in the owner's words (calendar sync, 26.12.2026); others as before.
        setMessage(upstreamError === "calendar_busy" ? ownerErrorText(lang, upstreamError) : `${tr.failed} ${upstreamError}`.trim());
        setBusy(null);
        return;
      }

      if (json.calendar_warning) {
        setMessage(ownerErrorText(lang, String(json.calendar_warning)));
        setTimeout(() => window.location.reload(), 6000);
        return;
      }
      setMessage(tr.success);
      window.location.reload();
    } catch (err) {
      setMessage(`${tr.failed} ${String(err)}`);
      setBusy(null);
    }
  }

  const buttonStyle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
    padding: "0 16px",
    borderRadius: 10,
    border: "1px solid rgba(255,255,255,0.18)",
    background: "rgba(255,255,255,0.06)",
    color: "inherit",
    fontWeight: 700,
    cursor: "pointer",
    textDecoration: "none",
  };

  return (
    <div style={{ marginTop: 18 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {/* Decision buttons exist only while a decision is possible; a disabled look-alike invites clicks. */}
        {canConfirm ? (
          <button type="button" style={buttonStyle} onClick={() => run("confirm")} disabled={busy !== null}>
            {busy === "confirm" ? tr.working : tr.confirm}
          </button>
        ) : null}

        {canDecline ? (
          <button type="button" style={buttonStyle} onClick={() => run("decline")} disabled={busy !== null}>
            {busy === "decline" ? tr.working : tr.decline}
          </button>
        ) : null}

        {false ? (
          <button type="button" style={buttonStyle} onClick={() => run("refund")} disabled={busy !== null || !canRefund}>
            {busy === "refund" ? tr.working : tr.refund}
          </button>
        ) : null}

        <button type="button" style={buttonStyle} onClick={() => window.location.reload()} disabled={busy !== null}>
          {tr.refresh}
        </button>
      </div>

      {message ? (
        <div
          style={{
            marginTop: 12,
            padding: 12,
            borderRadius: 10,
            border: "1px solid rgba(255,255,255,0.14)",
            background: "rgba(255,255,255,0.04)",
            fontWeight: 600,
          }}
        >
          {message}
        </div>
      ) : null}
    </div>
  );
}
