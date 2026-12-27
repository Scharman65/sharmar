// Fee refund to a bank account (27.12.2026): the page behind the personal link in the e-mail. Not indexed,
// no referrer, and the IBAN is never shown back here.
import type { Metadata } from "next";
import { isLang, type Lang } from "@/i18n";
import { ownerInternalHeader } from "@/lib/auth/ownerInternalAuth";
import { REFUND_BANK_TOKEN, feeText, refundBankCopy, refundBankStateText, untilText, type RefundBankView } from "@/lib/refundBank";
import RefundBankForm from "./RefundBankForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type Props = { params: Promise<{ lang: string; token: string }> };

async function loadView(token: string): Promise<{ view: RefundBankView | null; failed: boolean }> {
  if (!REFUND_BANK_TOKEN.test(token)) return { view: null, failed: false };
  const base = (process.env.STRAPI_URL || process.env.NEXT_PUBLIC_STRAPI_URL || "").trim().replace(/\/+$/, "");
  const auth = ownerInternalHeader();
  if (!base || !auth) return { view: null, failed: true };
  try {
    const res = await fetch(`${base}/api/refund-bank/${encodeURIComponent(token)}`, { headers: auth, cache: "no-store" });
    if (res.status === 404) return { view: null, failed: false };
    const data = await res.json().catch(() => null);
    return data?.ok && typeof data.state === "string" ? { view: data as RefundBankView, failed: false } : { view: null, failed: true };
  } catch {
    return { view: null, failed: true };
  }
}

export default async function RefundBankPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";
  const c = refundBankCopy(lang);
  const { view, failed } = await loadView(token);

  const box: React.CSSProperties = { maxWidth: 560, margin: "40px auto", padding: "0 16px" };
  if (!view) {
    return (
      <main style={box}>
        <h1 style={{ fontSize: 26, marginBottom: 12 }}>{c.pageTitle}</h1>
        <p>{failed ? c.failed : c.invalid}</p>
      </main>
    );
  }

  const fee = feeText(view.fee, view.currency);
  return (
    <main style={box}>
      <h1 style={{ fontSize: 26, marginBottom: 16 }}>{c.pageTitle}</h1>
      <section style={{ padding: 16, borderRadius: 12, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.04)" }}>
        {view.reference ? (
          <div style={{ display: "flex", gap: 8, padding: "6px 0" }}>
            <span style={{ opacity: 0.7, minWidth: 90 }}>{c.booking}</span>
            <strong>{view.reference}</strong>
          </div>
        ) : null}
        {fee ? (
          <div style={{ display: "flex", gap: 8, padding: "6px 0" }}>
            <span style={{ opacity: 0.7, minWidth: 90 }}>{c.amount}</span>
            <strong>{fee}</strong>
          </div>
        ) : null}
      </section>

      {view.state === "open" ? (
        <>
          <p style={{ lineHeight: 1.6, marginTop: 18 }}>{c.intro(fee)}</p>
          <p style={{ lineHeight: 1.6, opacity: 0.85 }}>{c.until(untilText(view.expiresAt, lang))}</p>
          <RefundBankForm lang={lang} token={token} />
        </>
      ) : (
        <p style={{ lineHeight: 1.6, marginTop: 18 }}>{refundBankStateText(view, lang)}</p>
      )}
    </main>
  );
}
