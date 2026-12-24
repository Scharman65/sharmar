"use client";

// "Ask for changes" right in the boat card (24.12.2026): one comment to the owner, no "start review" first.
// The owner sees the comment in the cabinet; for a published boat guests keep seeing the published version.
import { useRef, useState } from "react";

type Lang = "ru" | "en" | "me";
type Props = { lang: Lang; documentId: string; disabled?: boolean; onDone: () => void | Promise<void> };

const T = {
  ru: {
    open: "Попросить доработать",
    label: "Что исправить владельцу (он увидит это в кабинете)",
    placeholder: "Например: добавьте фото салона, уточните вместимость",
    send: "Отправить владельцу",
    cancel: "Отмена",
    short: "Напишите, что исправить (не короче 5 символов).",
    failed: "Не удалось отправить. Обновите страницу и попробуйте ещё раз.",
    done: "Отправлено владельцу. Лодка ждёт его исправлений.",
  },
  en: {
    open: "Ask for changes",
    label: "What the owner should fix (shown in the cabinet)",
    placeholder: "E.g. add cabin photos, check the capacity",
    send: "Send to the owner",
    cancel: "Cancel",
    short: "Write what to fix (at least 5 characters).",
    failed: "Could not send. Refresh the page and try again.",
    done: "Sent to the owner. The boat waits for the owner's fixes.",
  },
  me: {
    open: "Zatraži doradu",
    label: "Šta vlasnik treba da ispravi (vidjeće u nalogu)",
    placeholder: "Npr. dodajte fotografije kabine, provjerite kapacitet",
    send: "Pošalji vlasniku",
    cancel: "Otkaži",
    short: "Napišite šta treba ispraviti (najmanje 5 znakova).",
    failed: "Slanje nije uspjelo. Osvježite stranicu i pokušajte ponovo.",
    done: "Poslato vlasniku. Plovilo čeka njegove ispravke.",
  },
};

export default function AdminBoatRequestChanges({ lang, documentId, disabled, onDone }: Props) {
  const t = T[lang];
  const [open, setOpen] = useState(false);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function send() {
    if (sending.current) return;
    if (comment.trim().length < 5) {
      setMessage({ ok: false, text: t.short });
      return;
    }
    sending.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        credentials: "same-origin",
        body: JSON.stringify({ entityType: "boat", documentId, action: "request_changes", comment: comment.trim() }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.ok) {
        setMessage({ ok: false, text: t.failed });
        return;
      }
      setComment("");
      setOpen(false);
      setMessage({ ok: true, text: t.done });
      await onDone();
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <span className="request-changes">
      {!open ? (
        <button type="button" disabled={disabled || busy} onClick={() => setOpen(true)}>
          {t.open}
        </button>
      ) : (
        <span className="form">
          <label>
            {t.label}
            <textarea rows={3} maxLength={1000} value={comment} placeholder={t.placeholder} onChange={(e) => setComment(e.target.value)} />
          </label>
          <span className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => void send()}>
              {t.send}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)}>
              {t.cancel}
            </button>
          </span>
        </span>
      )}
      {message ? <span className={message.ok ? "ok" : "bad"}>{message.text}</span> : null}
      <style jsx>{`
        .request-changes {
          display: inline-grid;
          gap: 6px;
        }
        .form {
          display: grid;
          gap: 6px;
          min-width: min(520px, 90vw);
        }
        label {
          display: grid;
          gap: 4px;
          font-size: 13px;
          color: rgba(246, 243, 237, 0.75);
        }
        textarea {
          border: 1px solid rgba(255, 255, 255, 0.18);
          border-radius: 8px;
          background: rgba(255, 255, 255, 0.04);
          color: inherit;
          font: inherit;
          padding: 7px 9px;
        }
        .row {
          display: flex;
          gap: 8px;
        }
        button {
          border: 1px solid rgba(251, 191, 36, 0.45);
          border-radius: 8px;
          background: rgba(245, 158, 11, 0.12);
          color: #fde68a;
          cursor: pointer;
          font: inherit;
          font-weight: 700;
          padding: 7px 12px;
        }
        button.primary {
          background: rgba(245, 158, 11, 0.22);
        }
        button:disabled {
          opacity: 0.5;
          cursor: default;
        }
        .ok {
          color: #b9f5cf;
          font-weight: 700;
        }
        .bad {
          color: #ffd6d1;
          font-weight: 700;
        }
      `}</style>
    </span>
  );
}
