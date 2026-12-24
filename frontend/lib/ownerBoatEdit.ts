// Owner edits a boat (24.12.2026, decision 23.12): a boat that is live in the catalogue is edited as a draft;
// the catalogue keeps the published version, and the changes go straight to review (and to automatic
// translation). A boat under review cannot be edited until the admin answers.

export type OwnerBoatEditPlan =
  | { ok: true; live: boolean; moderationStatus: "draft" | "submitted" }
  | { ok: false; code: "boat_under_review" | "boat_archived" };

const UNDER_REVIEW = new Set(["submitted", "under_review", "approved"]);

export function planOwnerBoatEdit(moderationStatus: string | null | undefined, isLive: boolean): OwnerBoatEditPlan {
  const status = String(moderationStatus || "draft");
  if (status === "archived") return { ok: false, code: "boat_archived" };
  if (UNDER_REVIEW.has(status)) return { ok: false, code: "boat_under_review" };
  return isLive ? { ok: true, live: true, moderationStatus: "submitted" } : { ok: true, live: false, moderationStatus: "draft" };
}

type Lang = "ru" | "en" | "me";
const l = (lang: string): Lang => (lang === "ru" || lang === "me" ? lang : "en");

export function ownerBoatEditErrorText(code: string, lang: string): string | null {
  const t = {
    boat_under_review: {
      ru: "Лодка сейчас на проверке. Править её можно после ответа администратора.",
      me: "Plovilo je trenutno na provjeri. Možete ga mijenjati nakon odgovora administratora.",
      en: "The boat is under review now. You can edit it after the admin answers.",
    },
    boat_archived: {
      ru: "Лодка в архиве. Напишите в поддержку Sharmar, если хотите вернуть её.",
      me: "Plovilo je u arhivi. Pišite podršci Sharmar-a ako želite da ga vratite.",
      en: "The boat is archived. Write to Sharmar support if you want it back.",
    },
  } as Record<string, Record<Lang, string>>;
  return t[code]?.[l(lang)] ?? null;
}

// What the owner reads on a live boat: guests keep seeing the published version until the changes are checked.
export function ownerLiveBoatNote(moderationStatus: string | null | undefined, lang: string): string | null {
  const status = String(moderationStatus || "");
  const L = l(lang);
  if (UNDER_REVIEW.has(status)) {
    return {
      ru: "Ваши изменения на проверке. Гости пока видят прежнюю версию лодки.",
      me: "Vaše izmjene su na provjeri. Gosti za sada vide prethodnu verziju plovila.",
      en: "Your changes are under review. Guests still see the previous version of the boat.",
    }[L];
  }
  if (status === "needs_changes") {
    return {
      ru: "Администратор просит доработать изменения. Гости видят прежнюю версию лодки.",
      me: "Administrator traži doradu izmjena. Gosti vide prethodnu verziju plovila.",
      en: "The admin asks you to rework the changes. Guests see the previous version of the boat.",
    }[L];
  }
  return {
    ru: "Опубликована. Можно править: изменения уйдут на проверку, а гости до одобрения увидят прежнюю версию.",
    me: "Objavljeno. Možete mijenjati: izmjene idu na provjeru, a gosti do odobrenja vide prethodnu verziju.",
    en: "Published. You can edit it: the changes go to review, and guests see the previous version until approval.",
  }[L];
}
