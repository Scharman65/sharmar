import Link from "next/link";
import { bookingStatusLabel } from "@/lib/bookingStatusLabels";
import OwnerActions from "./OwnerActions";
import { isLang, type Lang } from "@/i18n";
import { formatPaymentAmount } from "@/lib/paymentSplit";
import { resolvePublicTokenFromOwnerToken } from "@/lib/auth/ownerBookingAccess";
import { canOwnerSeeGuestContacts } from "@/lib/bookingContactPolicy";
import { bookingReference, displayBoatTitle } from "@/lib/bookingReference";
import { bookingTimeZone, formatBookingDateTime, formatBookingRange } from "@/lib/bookingTime";

type Props = {
  params: Promise<{ lang: string; token: string }>;
};

type StatusPayload = {
  ok?: boolean;
  public_token?: string;
  booking_request?: {
    id?: number | string;
    status?: string | null;
    public_token?: string | null;
    full_name?: string | null;
    phone?: string | null;
    email?: string | null;
    start_datetime?: string | null;
    end_datetime?: string | null;
    people_count?: number | string | null;
    need_skipper?: boolean | null;
    notes?: string | null;
    owner_amount?: number | string | null;
    marketplace_fee_amount?: number | string | null;
    customer_total_amount?: number | string | null;
    currency?: string | null;
    decided_at?: string | null;
    approved_at?: string | null;
    decision_note?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    booking_mode?: string | null;
    owner_response_due_at?: string | null;
    payment_due_at?: string | null;
    boat?: {
      id?: number | string;
      document_id?: string | null;
      title?: string | null;
      slug?: string | null;
    } | null;
    experience?: {
      id?: number | string;
      document_id?: string | null;
      title?: string | null;
      slug?: string | null;
      duration_hours?: number | string | null;
      price?: number | string | null;
      currency?: string | null;
    } | null;
  } | null;
  payment?: {
    id?: number | string;
    provider?: string | null;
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
  return bookingStatusLabel(lang, status);
}

function copy(lang: Lang) {
  if (lang === "ru") {
    return {
      paidNote: "Комиссия за онлайн-бронирование оплачена Sharmar. Стоимость поездки клиент оплачивает напрямую владельцу во время поездки.",
      unpaidNote: "Заявка создана. Комиссия за онлайн-бронирование пока не оплачена. Подтвердите доступность, чтобы клиент мог перейти к следующему шагу.",
      awaitingPaymentNote: "Вы одобрили заявку. Гость оплачивает комиссию Sharmar до указанного срока; после оплаты бронирование подтвердится и откроются контакты.",
      closedNote: "Заявка закрыта. Действий не требуется.",
      requestDetails: "Детали заявки",
      boat: "Лодка",
      route: "Маршрут",
      customerName: "Имя клиента",
      customerPhone: "Телефон клиента",
      customerEmail: "Email клиента",
      dateTime: "Дата и время",
      people: "Гости",
      skipper: "Шкипер",
      yes: "Да",
      no: "Нет",
      ownerAmount: "Стоимость поездки владельцу",
      bookingFee: "Комиссия Sharmar",
      totalAmount: "Общая стоимость",
      notes: "Комментарий",
      notProvided: "Не указано",
      respondBy: "Ответить до",
      payBy: "Гость оплачивает до",
      guestContacts: "Контакты гостя",
      guestContactsHidden: "Откроются после оплаты бронирования",
    };
  }

  if (lang === "me") {
    return {
      paidNote: "Naknada za online rezervaciju je plaćena Sharmaru. Cijenu vožnje gost plaća direktno vlasniku tokom vožnje.",
      unpaidNote: "Zahtjev je kreiran. Naknada za online rezervaciju još nije plaćena. Potvrdite dostupnost kako bi gost mogao preći na sljedeći korak.",
      awaitingPaymentNote: "Odobrili ste zahtjev. Gost plaća Sharmar naknadu do navedenog roka; nakon plaćanja rezervacija je potvrđena i kontakti postaju dostupni.",
      closedNote: "Zahtjev je zatvoren. Nije potrebna nikakva radnja.",
      requestDetails: "Detalji zahtjeva",
      boat: "Plovilo",
      route: "Ruta",
      customerName: "Ime gosta",
      customerPhone: "Telefon gosta",
      customerEmail: "Email gosta",
      dateTime: "Datum i vrijeme",
      people: "Gosti",
      skipper: "Skiper",
      yes: "Da",
      no: "Ne",
      ownerAmount: "Cijena vožnje vlasniku",
      bookingFee: "Sharmar naknada",
      totalAmount: "Ukupno za gosta",
      notes: "Napomena",
      notProvided: "Nije navedeno",
      respondBy: "Odgovorite do",
      payBy: "Gost plaća do",
      guestContacts: "Kontakt gosta",
      guestContactsHidden: "Biće dostupni nakon plaćanja rezervacije",
    };
  }

  return {
      paidNote: "The online booking fee has been paid to Sharmar. The trip price is paid directly to the owner during the trip.",
      unpaidNote: "The request has been created. The online booking fee has not been paid yet. Confirm availability so the guest can proceed to the next step.",
      awaitingPaymentNote: "You approved the request. The guest pays the Sharmar fee by the deadline shown; once paid, the booking is confirmed and contacts are shared.",
      closedNote: "This request is closed. No action is needed.",
    requestDetails: "Request details",
    boat: "Boat",
    route: "Route",
    customerName: "Guest name",
    customerPhone: "Guest phone",
    customerEmail: "Guest email",
    dateTime: "Date and time",
    people: "People",
    skipper: "Skipper",
    yes: "Yes",
    no: "No",
    ownerAmount: "Trip price to owner",
    bookingFee: "Sharmar booking fee",
    totalAmount: "Guest total",
    notes: "Notes",
    notProvided: "Not provided",
    respondBy: "Respond by",
    payBy: "Guest pays by",
    guestContacts: "Guest contacts",
    guestContactsHidden: "Shared after the booking fee is paid",
  };
}

function formatMoney(value: unknown, currency: string | null | undefined, lang: Lang): string {
  if (value === null || value === undefined || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return "—";
  return formatPaymentAmount(n, currency || "EUR", lang);
}

function formatDateTime(lang: Lang, value: string | null | undefined): string {
  return formatBookingDateTime(value, lang, bookingTimeZone()) || "—";
}

function formatRange(lang: Lang, start: string | null | undefined, end: string | null | undefined): string {
  return formatBookingRange(start, end, lang, bookingTimeZone()) || "—";
}

// Which explanation the owner needs for the request's current state.
function ownerNoteStatus(status: string | null | undefined): "pending" | "awaiting_payment" | "closed" {
  const s = String(status || "").trim();
  if (s === "approved_awaiting_payment" || s === "awaiting_payment") return "awaiting_payment";
  if (["declined", "owner_expired", "payment_expired", "cancelled", "expired"].includes(s)) return "closed";
  return "pending";
}

function textValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function isPaidPayment(status: string | null | undefined): boolean {
  const s = String(status || "").trim().toLowerCase();
  return ["succeeded", "deposit_paid", "paid_pending_owner", "confirmed"].includes(s);
}

async function loadBookingStatus(token: string, lang: Lang): Promise<StatusPayload | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;

  const base =
    process.env.STRAPI_URL ||
    process.env.NEXT_PUBLIC_STRAPI_URL ||
    "https://api.sharmar.me";

  // The owner reads the boat and route names in the page's language.
  const url = `${String(base).replace(/\/+$/, "")}/api/booking-requests/${encodeURIComponent(cleanToken)}/status?locale=${lang}`;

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

export default async function OwnerPage({ params }: Props) {
  const { lang: rawLang, token } = await params;
  const lang: Lang = isLang(rawLang) ? rawLang : "en";

  // The URL carries the owner's secret link token; map it to the booking server-side.
  // A customer's public booking token does not resolve here.
  const publicToken = await resolvePublicTokenFromOwnerToken(token);
  const statusData = publicToken ? await loadBookingStatus(publicToken, lang) : null;

  const bookingRequestStatus = statusData?.booking_request?.status ?? null;
  const paymentStatus = statusData?.payment?.status ?? null;
  const bookingStatus = statusData?.booking?.status ?? null;
  const br = statusData?.booking_request ?? null;
  const c = copy(lang);
  const currency = br?.currency || br?.experience?.currency || "EUR";
  const boatTitle = displayBoatTitle(textValue(br?.boat?.title) || textValue(br?.boat?.slug));
  const routeTitle = textValue(br?.experience?.title) || textValue(br?.experience?.slug);
  const feeNote = statusData?.payment && isPaidPayment(paymentStatus)
    ? c.paidNote
    : ownerNoteStatus(bookingRequestStatus) === "awaiting_payment"
      ? c.awaitingPaymentNote
      : ownerNoteStatus(bookingRequestStatus) === "closed"
        ? c.closedNote
        : c.unpaidNote;
  // ADR-0003 §5.4 (3): guest name, contacts and notes are rendered only after payment.
  const showGuestContacts = canOwnerSeeGuestContacts(bookingRequestStatus);
  const detailRows = [
    { label: c.boat, value: boatTitle, visible: Boolean(boatTitle) },
    { label: c.route, value: routeTitle, visible: Boolean(routeTitle) },
    { label: c.customerName, value: textValue(br?.full_name), visible: showGuestContacts },
    { label: c.customerPhone, value: textValue(br?.phone), visible: showGuestContacts },
    { label: c.customerEmail, value: textValue(br?.email), visible: showGuestContacts && Boolean(textValue(br?.email)) },
    { label: c.guestContacts, value: c.guestContactsHidden, visible: !showGuestContacts },
    { label: c.dateTime, value: formatRange(lang, br?.start_datetime, br?.end_datetime), visible: true },
    {
      label: c.respondBy,
      value: formatDateTime(lang, br?.owner_response_due_at),
      visible: bookingRequestStatus === "pending_owner" && Boolean(br?.owner_response_due_at),
    },
    {
      label: c.payBy,
      value: formatDateTime(lang, br?.payment_due_at),
      visible: bookingRequestStatus === "approved_awaiting_payment" && Boolean(br?.payment_due_at),
    },
    { label: c.people, value: textValue(br?.people_count), visible: br?.people_count !== null && br?.people_count !== undefined },
    {
      label: c.skipper,
      value: br?.need_skipper === true ? c.yes : br?.need_skipper === false ? c.no : "",
      visible: br?.need_skipper !== null && br?.need_skipper !== undefined,
    },
    { label: c.ownerAmount, value: formatMoney(br?.owner_amount, currency, lang), visible: br?.owner_amount !== null && br?.owner_amount !== undefined },
    { label: c.bookingFee, value: formatMoney(br?.marketplace_fee_amount, currency, lang), visible: br?.marketplace_fee_amount !== null && br?.marketplace_fee_amount !== undefined },
    { label: c.totalAmount, value: formatMoney(br?.customer_total_amount, currency, lang), visible: br?.customer_total_amount !== null && br?.customer_total_amount !== undefined },
    { label: c.notes, value: textValue(br?.notes), visible: showGuestContacts && Boolean(textValue(br?.notes)) },
  ];

  const title =
    lang === "ru"
      ? "Решение владельца по заявке"
      : lang === "me"
        ? "Odluka vlasnika o zahtjevu"
        : "Owner decision for booking request";

  const intro =
    lang === "ru"
      ? "Страница владельца лодки. Здесь отображается текущий статус заявки, платежа и бронирования."
      : lang === "me"
        ? "Stranica za vlasnika broda. Ovdje je prikazan trenutni status zahtjeva, plaćanja i rezervacije."
        : "Boat owner page. This page shows the current request, payment, and booking status.";

  const refLabel =
    lang === "ru"
      ? "Номер заявки"
      : lang === "me"
        ? "Broj zahtjeva"
        : "Request number";

  const requestLabel =
    lang === "ru"
      ? "Статус заявки"
      : lang === "me"
        ? "Status zahtjeva"
        : "Request status";

  const paymentLabel =
    lang === "ru"
      ? "Статус платежа"
      : lang === "me"
        ? "Status plaćanja"
        : "Payment status";

  const bookingLabel =
    lang === "ru"
      ? "Статус бронирования"
      : lang === "me"
        ? "Status rezervacije"
        : "Booking status";

  const notFoundText =
    lang === "ru"
      ? "Не удалось загрузить статус по этому токену."
      : lang === "me"
        ? "Nije moguće učitati status za ovaj token."
        : "Could not load status for this token.";

  const backLabel =
    lang === "ru"
      ? "К списку лодок"
      : lang === "me"
        ? "Nazad na listu brodova"
        : "Back to boats";

  return (
    <main className="main">
      <div className="container">
        <h1 className="h1">{title}</h1>

        <p className="kicker" style={{ marginTop: 12 }}>
          {intro}
        </p>

        <p className="kicker" style={{ marginTop: 8 }}>
          {feeNote}
        </p>

        {bookingReference(publicToken) ? (
          <p className="kicker" style={{ marginTop: 12 }}>
            {refLabel}: <b>{bookingReference(publicToken)}</b>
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
            <div className="kicker">{requestLabel}</div>
            <div style={{ marginTop: 6, fontWeight: 700 }}>
              {statusLabel(lang, bookingRequestStatus)}
            </div>

            {paymentStatus ? (
              <>
                <div className="kicker" style={{ marginTop: 14 }}>
                  {paymentLabel}
                </div>
                <div style={{ marginTop: 6, fontWeight: 700 }}>
                  {statusLabel(lang, paymentStatus)}
                </div>
              </>
            ) : null}

            {bookingStatus ? (
              <>
                <div className="kicker" style={{ marginTop: 14 }}>
                  {bookingLabel}
                </div>
                <div style={{ marginTop: 6, fontWeight: 700 }}>
                  {statusLabel(lang, bookingStatus)}
                </div>
              </>
            ) : null}

            <section
              aria-label={c.requestDetails}
              style={{
                marginTop: 18,
                borderTop: "1px solid rgba(255,255,255,0.12)",
                paddingTop: 18,
              }}
            >
              <div className="kicker">{c.requestDetails}</div>
              <div style={{ display: "grid", gap: 10, marginTop: 10 }}>
                {detailRows.filter((row) => row.visible).map((row) => (
                  <div
                    key={row.label}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "minmax(140px, 0.45fr) minmax(0, 1fr)",
                      gap: 12,
                      alignItems: "start",
                    }}
                  >
                    <span style={{ color: "rgba(255,255,255,0.66)" }}>{row.label}</span>
                    <b style={{ overflowWrap: "anywhere" }}>{row.value || c.notProvided}</b>
                  </div>
                ))}
              </div>
            </section>

            <OwnerActions
              lang={lang}
              token={token}
              requestStatus={bookingRequestStatus}
              paymentStatus={paymentStatus}
              bookingStatus={bookingStatus}
            />
          </div>
        ) : (
          <div
            style={{
              marginTop: 18,
              padding: 16,
              borderRadius: 12,
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(255,255,255,0.04)",
            }}
          >
            <div style={{ fontWeight: 700 }}>{notFoundText}</div>
          </div>
        )}

        <div className="actions" style={{ marginTop: 24 }}>
          <Link className="button" href={`/${lang}/boats`}>
            {backLabel}
          </Link>
        </div>
      </div>
    </main>
  );
}
