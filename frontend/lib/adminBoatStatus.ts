// One sentence at the top of each boat card: what state the boat is in and who has to act (admin restructure 24.12.2026).
import type { AdminLang } from "./adminOwners";

export type BoatCategory = "admin" | "published" | "owner" | "closed";
export type BoatNextStep = { tone: "red" | "yellow" | "green" | "grey"; text: string; category: BoatCategory };

/** Badge on one boat's row (singular; the filters use the plural BOAT_CATEGORY_LABELS). */
export const BOAT_ROW_LABELS: Record<AdminLang, Record<BoatCategory, string>> = {
  ru: { admin: "Нужно ваше действие", published: "Опубликована", owner: "Ждём владельца", closed: "В архиве" },
  en: { admin: "Needs your action", published: "Published", owner: "Waiting for the owner", closed: "Archived" },
  me: { admin: "Treba vaša radnja", published: "Objavljeno", owner: "Čekamo vlasnika", closed: "U arhivi" },
};

export const BOAT_CATEGORY_LABELS: Record<AdminLang, Record<BoatCategory | "all", string>> = {
  ru: { admin: "Нужно ваше действие", published: "Опубликованы", owner: "Ждём владельца", closed: "Архив и отклонённые", all: "Все" },
  en: { admin: "Need your action", published: "Published", owner: "Waiting for the owner", closed: "Archived and rejected", all: "All" },
  me: { admin: "Treba vaša radnja", published: "Objavljena", owner: "Čekamo vlasnika", closed: "Arhiva i odbijena", all: "Sva" },
};

const T = {
  ru: {
    liveChanges: "Владелец изменил опубликованную лодку. Гости пока видят прежнюю версию: проверьте изменения ниже и нажмите «Опубликовать изменения».",
    liveChangesBlocked: (issue: string) => `Владелец изменил опубликованную лодку, но опубликовать изменения пока нельзя: ${issue}`,
    liveNeedsChanges: "Ждём владельца: вы попросили доработать изменения. Гости видят прежнюю версию.",
    review: "Ждёт вашей проверки: проверьте тексты и фото и нажмите «Опубликовать».",
    reviewBlocked: (issue: string) => `Ждёт вашей проверки, но опубликовать пока нельзя: ${issue}`,
    approved: "Одобрена, но ещё не опубликована: нажмите «Опубликовать».",
    published: "Опубликована, гости видят её в каталоге. Всё в порядке.",
    publishedIssue: (issue: string) => `Опубликована, но есть замечание: ${issue}`,
    owner: "Ждём владельца: он ещё не отправил лодку на проверку.",
    changes: "Ждём владельца: вы попросили доработать лодку.",
    rejected: "Отклонена.",
    archived: "В архиве, гости её не видят.",
  },
  en: {
    liveChanges: "The owner changed a published boat. Guests still see the previous version: check the changes below and press “Publish changes”.",
    liveChangesBlocked: (issue: string) => `The owner changed a published boat, but the changes cannot be published yet: ${issue}`,
    liveNeedsChanges: "Waiting for the owner: you asked to rework the changes. Guests see the previous version.",
    review: "Waiting for your review: check the texts and photos and press “Publish”.",
    reviewBlocked: (issue: string) => `Waiting for your review, but it cannot be published yet: ${issue}`,
    approved: "Approved but not published yet: press “Publish”.",
    published: "Published, guests see it in the catalogue. All fine.",
    publishedIssue: (issue: string) => `Published, with a remark: ${issue}`,
    owner: "Waiting for the owner: the boat has not been sent for review yet.",
    changes: "Waiting for the owner: you asked for changes.",
    rejected: "Rejected.",
    archived: "Archived, guests do not see it.",
  },
  me: {
    liveChanges: "Vlasnik je izmijenio objavljeno plovilo. Gosti za sada vide prethodnu verziju: provjerite izmjene ispod i pritisnite „Objavi izmjene“.",
    liveChangesBlocked: (issue: string) => `Vlasnik je izmijenio objavljeno plovilo, ali se izmjene još ne mogu objaviti: ${issue}`,
    liveNeedsChanges: "Čekamo vlasnika: zatražili ste doradu izmjena. Gosti vide prethodnu verziju.",
    review: "Čeka vašu provjeru: provjerite tekstove i fotografije i pritisnite „Objavi“.",
    reviewBlocked: (issue: string) => `Čeka vašu provjeru, ali se još ne može objaviti: ${issue}`,
    approved: "Odobreno, ali još nije objavljeno: pritisnite „Objavi“.",
    published: "Objavljeno, gosti ga vide u katalogu. Sve je u redu.",
    publishedIssue: (issue: string) => `Objavljeno, uz napomenu: ${issue}`,
    owner: "Čekamo vlasnika: plovilo još nije poslato na provjeru.",
    changes: "Čekamo vlasnika: zatražili ste doradu.",
    rejected: "Odbijeno.",
    archived: "U arhivi, gosti ga ne vide.",
  },
};

export function boatNextStep(
  input: { moderationStatus: string; published: boolean; issues: string[]; draftStatus?: string },
  lang: AdminLang
): BoatNextStep {
  const t = T[lang];
  const issue = input.issues[0] ?? "";
  // A live boat whose owner sent changes: the published row says "published", the draft carries the review.
  if (input.published && ["submitted", "under_review", "approved"].includes(input.draftStatus ?? "")) {
    return { tone: "red", text: issue ? t.liveChangesBlocked(issue) : t.liveChanges, category: "admin" };
  }
  if (input.published && input.draftStatus === "needs_changes") {
    return { tone: "yellow", text: t.liveNeedsChanges, category: "owner" };
  }
  switch (input.moderationStatus) {
    case "submitted":
    case "under_review":
      return { tone: "red", text: issue ? t.reviewBlocked(issue) : t.review, category: "admin" };
    case "approved":
      return { tone: "red", text: issue ? t.reviewBlocked(issue) : t.approved, category: "admin" };
    case "needs_changes":
      return { tone: "yellow", text: t.changes, category: "owner" };
    case "rejected":
      return { tone: "grey", text: t.rejected, category: "closed" };
    case "archived":
      return { tone: "grey", text: t.archived, category: "closed" };
    default:
      if (input.published || input.moderationStatus === "published") {
        return issue
          ? { tone: "yellow", text: t.publishedIssue(issue), category: "published" }
          : { tone: "green", text: t.published, category: "published" };
      }
      return { tone: "yellow", text: t.owner, category: "owner" };
  }
}
