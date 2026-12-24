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

export function boatNextStep(input: { moderationStatus: string; published: boolean; issues: string[] }, lang: AdminLang): BoatNextStep {
  const t = T[lang];
  const issue = input.issues[0] ?? "";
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
