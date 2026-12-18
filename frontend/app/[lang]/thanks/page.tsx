import Link from "next/link";
import { bookingReference } from "@/lib/bookingReference";
import { bookingStatusLabel as labelForStatus } from "@/lib/bookingStatusLabels";
import { formatBookingDateTime } from "@/lib/bookingTime";
import type { Metadata } from "next";
import { absoluteLocalizedUrl, isLang, languageAlternates, t, type Lang } from "@/i18n";

type Props = {
  params: Promise<{ lang: string }>;
  searchParams?: Promise<{ payment?: string; token?: string }>;
};

type MetadataProps = {
  params: Promise<{ lang: string }>;
};

const THANKS_SEO: Record<Lang, { title: string; description: string }> = {
  en: {
    title: "Request sent | Sharmar",
    description: "Your Sharmar request has been received. Track the next booking step and return to available boats.",
  },
  ru: {
    title: "Заявка отправлена | Sharmar",
    description: "Ваша заявка Sharmar получена. Следите за следующим шагом бронирования и вернитесь к доступным лодкам.",
  },
  me: {
    title: "Upit je poslat | Sharmar",
    description: "Vaš Sharmar upit je primljen. Pratite sljedeći korak rezervacije i vratite se dostupnim plovilima.",
  },
};

type StatusPayload = {
  ok?: boolean;
  public_token?: string;
  booking_request?: {
    id?: number | string;
    status?: string | null;
    owner_response_due_at?: string | null;
    payment_due_at?: string | null;
    decided_at?: string | null;
    approved_at?: string | null;
    decision_note?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
  } | null;
  payment?: {
    id?: number | string;
    provider_intent_id?: string | null;
    status?: string | null;
    booking_id?: number | string | null;
    created_at?: string | null;
    updated_at?: string | null;
  } | null;
  booking?: {
    id?: number | string;
    status?: string | null;
    payment_intent_id?: string | null;
    refund_id?: string | null;
    created_at?: string | null;
  } | null;
};

function statusLabel(lang: Lang, status: string | null | undefined): string {
  return labelForStatus(lang, status);
}

async function loadBookingStatus(token: string): Promise<StatusPayload | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;

  const base =
    process.env.NEXT_PUBLIC_STRAPI_URL ||
    process.env.STRAPI_URL ||
    "https://api.sharmar.me";

  

  const url = `${String(base).replace(/\/+$/, "")}/api/booking-requests/${encodeURIComponent(cleanToken)}/status`;

  try {
    const res = await fetch(url, {
      method: "GET",
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    });

    if (!res.ok) return null;

    const json = (await res.json()) as StatusPayload;
    if (!json || json.ok !== true) return null;

    return json;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: MetadataProps): Promise<Metadata> {
  const { lang: raw } = await params;
  const lang: Lang = isLang(raw) ? raw : "en";
  const seo = THANKS_SEO[lang];
  const canonical = absoluteLocalizedUrl(lang, "thanks");

  return {
    title: seo.title,
    description: seo.description,
    alternates: {
      canonical,
      languages: languageAlternates("thanks"),
    },
    openGraph: {
      title: seo.title,
      description: seo.description,
      url: canonical,
      siteName: "Sharmar",
      locale: lang === "me" ? "sr_Latn_ME" : lang,
      type: "website",
    },
  };
}

export default async function ThanksPage({ params, searchParams }: Props) {
  const { lang: raw } = await params;
  const lang: Lang = isLang(raw) ? raw : "en";
  const tr = t(lang);

  const sp = (await searchParams) ?? {};
  const paymentStatus = typeof sp.payment === "string" ? sp.payment.trim() : "";
  const token = typeof sp.token === "string" ? sp.token.trim() : "";

  const isPaymentSuccess = paymentStatus === "success";
  const statusData = token ? await loadBookingStatus(token) : null;

  const bookingRequestStatus = statusData?.booking_request?.status ?? null;
  const paymentBackendStatus = statusData?.payment?.status ?? null;
  const bookingStatus = statusData?.booking?.status ?? null;

  const title = isPaymentSuccess
    ? lang === "ru"
      ? "Комиссия за бронирование оплачена"
      : lang === "me"
        ? "Naknada za rezervaciju je plaćena"
        : "Booking fee paid"
    : tr.booking.sentTitle;

  // ADR-0003: the booking is confirmed by the paid fee; in request mode the owner decides first.
  const ownerDeadline =
    bookingRequestStatus === "pending_owner"
      ? formatBookingDateTime(statusData?.booking_request?.owner_response_due_at ?? null, lang)
      : "";
  const text = isPaymentSuccess
    ? lang === "ru"
      ? "Оплата сбора за бронирование прошла успешно. Остаток оплачивается напрямую владельцу во время поездки. Как только платёж будет подтверждён, бронирование станет окончательным, и мы пришлём на email контакты владельца."
      : lang === "me"
        ? "Naknada za rezervaciju je uspješno plaćena. Preostali iznos plaća se direktno vlasniku tokom vožnje. Čim plaćanje bude potvrđeno, rezervacija postaje konačna i poslaćemo vam kontakt vlasnika na email."
        : "Booking fee payment was successful. The remaining amount is paid directly to the owner during the trip. As soon as the payment is confirmed, the booking becomes final and we will email you the owner's contact details."
    : ownerDeadline
      ? lang === "ru"
        ? `Заявка отправлена владельцу. Он ответит до ${ownerDeadline}. После одобрения на ваш email придёт ссылка на оплату сбора за бронирование.`
        : lang === "me"
          ? `Zahtjev je poslat vlasniku. Odgovoriće do ${ownerDeadline}. Nakon odobrenja na vaš email stiže link za plaćanje naknade za rezervaciju.`
          : `Your request was sent to the owner, who will reply by ${ownerDeadline}. Once approved, you will receive a link to pay the booking fee by email.`
      : tr.booking.sentText;

  const referenceLabel =
    lang === "ru"
      ? "Номер заявки"
      : lang === "me"
        ? "Broj zahtjeva"
        : "Request number";

  const bookingRequestStatusLabel =
    lang === "ru"
      ? "Статус заявки"
      : lang === "me"
        ? "Status zahtjeva"
        : "Request status";

  const paymentStatusLabel =
    lang === "ru"
      ? "Статус платежа"
      : lang === "me"
        ? "Status plaćanja"
        : "Payment status";

  const bookingStatusLabel =
    lang === "ru"
      ? "Статус бронирования"
      : lang === "me"
        ? "Status rezervacije"
        : "Booking status";

  return (
    <main className="main">
      <div className="container">
        <h1 className="h1">{title}</h1>

        <p className="kicker" style={{ marginTop: 12 }}>
          {text}
        </p>

        {token && bookingReference(token) ? (
          <p className="kicker" style={{ marginTop: 12 }}>
            {referenceLabel}: <b>{bookingReference(token)}</b>
          </p>
        ) : null}

        {statusData ? (
          <div
            style={{
              marginTop: 18,
              padding: 16,
              borderRadius: 12,
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(255,255,255,0.04)",
            }}
          >
            <div className="kicker">{bookingRequestStatusLabel}</div>
            <div style={{ marginTop: 6, fontWeight: 700 }}>
              {statusLabel(lang, bookingRequestStatus)}
            </div>

            {paymentBackendStatus ? (
              <>
                <div className="kicker" style={{ marginTop: 14 }}>
                  {paymentStatusLabel}
                </div>
                <div style={{ marginTop: 6, fontWeight: 700 }}>
                  {statusLabel(lang, paymentBackendStatus)}
                </div>
              </>
            ) : null}

            {bookingStatus ? (
              <>
                <div className="kicker" style={{ marginTop: 14 }}>
                  {bookingStatusLabel}
                </div>
                <div style={{ marginTop: 6, fontWeight: 700 }}>
                  {statusLabel(lang, bookingStatus)}
                </div>
              </>
            ) : null}
          </div>
        ) : null}

        <div className="actions" style={{ marginTop: 24 }}>
          <Link className="button" href={`/${lang}/boats`}>
            {tr.boat.back_to_list}
          </Link>
        </div>
      </div>
    </main>
  );
}
