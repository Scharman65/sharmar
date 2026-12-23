// Owner push notifications (free stage, layer 2): texts and browser checks. Pure, no network.

export type PushSupport = "supported" | "ios_add_to_home_screen" | "ios_too_old" | "unsupported";

export function isIosDevice(userAgent: string, maxTouchPoints = 0): boolean {
  return /iPhone|iPad|iPod/i.test(userAgent) || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

function iosMajor(userAgent: string): number | null {
  const m = /OS (\d+)[_.](\d+)/.exec(userAgent);
  return m ? Number(m[1]) + Number(m[2]) / 100 : null;
}

// iPhone/iPad: web push only for a site added to the Home Screen and opened from there (iOS 16.4+).
export function pushSupport(env: {
  userAgent: string;
  maxTouchPoints?: number;
  standalone: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
}): PushSupport {
  if (isIosDevice(env.userAgent, env.maxTouchPoints ?? 0)) {
    const v = iosMajor(env.userAgent);
    if (v !== null && v < 16.04) return "ios_too_old";
    if (!env.standalone) return "ios_add_to_home_screen";
  }
  return env.hasServiceWorker && env.hasPushManager && env.hasNotification ? "supported" : "unsupported";
}

export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = typeof atob === "function" ? atob(b64) : Buffer.from(b64, "base64").toString("binary");
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

const TEXTS = {
  ru: {
    title: "Уведомления на телефон",
    intro: "Бесплатные уведомления о новых заявках, подтверждении выхода и отменах. Письма продолжают приходить как обычно.",
    enable: "Получать уведомления на этом устройстве",
    disable: "Отключить на этом устройстве",
    test: "Прислать проверочное уведомление",
    on: "Включено на этом устройстве.",
    devices: (n: number) => `Устройств с уведомлениями: ${n}.`,
    working: "Подождите...",
    testSent: "Проверочное уведомление отправлено. Если оно не появилось за минуту, проверьте, что уведомления для сайта разрешены в настройках телефона.",
    denied: "Уведомления запрещены в настройках браузера. Разрешите их для sharmar.me и нажмите кнопку ещё раз.",
    unsupported: "Этот браузер не поддерживает уведомления. Откройте кабинет в Chrome на Android или на компьютере.",
    notConfigured: "Уведомления пока не включены на сервере. Письма приходят как обычно.",
    iosOld: "На iPhone уведомления работают с iOS 16.4 и новее. Обновите систему или пользуйтесь письмами.",
    iosSteps: [
      "Откройте этот кабинет в Safari.",
      "Нажмите «Поделиться» (квадрат со стрелкой вверх).",
      "Выберите «На экран Домой» и нажмите «Добавить».",
      "Откройте Sharmar с экрана «Домой», войдите в кабинет и нажмите кнопку здесь.",
    ],
    iosIntro: "На iPhone уведомления от сайта работают только после добавления на экран «Домой»:",
    error: "Не удалось включить уведомления. Попробуйте ещё раз.",
    tooMany: "Уведомления уже включены на 10 устройствах. Отключите одно из них.",
  },
  me: {
    title: "Obavještenja na telefon",
    intro: "Besplatna obavještenja o novim zahtjevima, potvrdi polaska i otkazivanjima. Mejlovi i dalje stižu kao i do sada.",
    enable: "Primaj obavještenja na ovom uređaju",
    disable: "Isključi na ovom uređaju",
    test: "Pošalji probno obavještenje",
    on: "Uključeno na ovom uređaju.",
    devices: (n: number) => `Uređaja sa obavještenjima: ${n}.`,
    working: "Sačekajte...",
    testSent: "Probno obavještenje je poslato. Ako se ne pojavi za minut, provjerite da su obavještenja za sajt dozvoljena u podešavanjima telefona.",
    denied: "Obavještenja su blokirana u podešavanjima pretraživača. Dozvolite ih za sharmar.me i pritisnite dugme ponovo.",
    unsupported: "Ovaj pretraživač ne podržava obavještenja. Otvorite kabinet u Chrome-u na Androidu ili na računaru.",
    notConfigured: "Obavještenja još nisu uključena na serveru. Mejlovi stižu kao i do sada.",
    iosOld: "Na iPhone-u obavještenja rade od iOS 16.4. Ažurirajte sistem ili koristite mejlove.",
    iosSteps: [
      "Otvorite ovaj kabinet u Safariju.",
      "Pritisnite „Podijeli“ (kvadrat sa strelicom nagore).",
      "Izaberite „Dodaj na početni ekran“ i pritisnite „Dodaj“.",
      "Otvorite Sharmar sa početnog ekrana, prijavite se i pritisnite dugme ovdje.",
    ],
    iosIntro: "Na iPhone-u obavještenja sa sajta rade tek nakon dodavanja na početni ekran:",
    error: "Obavještenja nisu uključena. Pokušajte ponovo.",
    tooMany: "Obavještenja su već uključena na 10 uređaja. Isključite jedan od njih.",
  },
  en: {
    title: "Phone notifications",
    intro: "Free notifications about new requests, trip confirmation and cancellations. E-mails keep coming as usual.",
    enable: "Get notifications on this device",
    disable: "Turn off on this device",
    test: "Send a test notification",
    on: "On for this device.",
    devices: (n: number) => `Devices with notifications: ${n}.`,
    working: "Please wait...",
    testSent: "Test notification sent. If it does not appear within a minute, check that notifications for the site are allowed in the phone settings.",
    denied: "Notifications are blocked in the browser settings. Allow them for sharmar.me and press the button again.",
    unsupported: "This browser does not support notifications. Open the owner account in Chrome on Android or on a computer.",
    notConfigured: "Notifications are not switched on on the server yet. E-mails arrive as usual.",
    iosOld: "On iPhone notifications work from iOS 16.4. Update the system or use e-mails.",
    iosSteps: [
      "Open this owner account in Safari.",
      "Tap Share (the square with an arrow up).",
      "Choose “Add to Home Screen” and tap “Add”.",
      "Open Sharmar from the Home Screen, sign in and press the button here.",
    ],
    iosIntro: "On iPhone, website notifications work only after adding the site to the Home Screen:",
    error: "Could not turn notifications on. Please try again.",
    tooMany: "Notifications are already on for 10 devices. Turn one of them off.",
  },
};

export type OwnerPushTexts = (typeof TEXTS)["en"];

export function ownerPushTexts(lang: string): OwnerPushTexts {
  return lang === "ru" ? TEXTS.ru : lang === "me" ? TEXTS.me : TEXTS.en;
}
