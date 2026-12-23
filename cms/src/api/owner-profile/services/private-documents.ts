// Owner documents (passport, ID, licence) are stored privately (audit 24.12.2026: on production they and their
// thumbnails opened from the internet without login, by direct /uploads/... address).
//
// Uploads still go through Strapi's upload API; right after a document is attached (and on every CMS start, for older
// files) the original is copied into owner_document_blobs, the file row gets a non-public address and the public
// copies (original and thumbnails) are deleted. Only the admin site reads documents, via the CMS admin API.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

type Knex = {
  raw(sql: string, bindings?: unknown[]): Promise<unknown>;
  transaction<T>(cb: (trx: Knex) => Promise<T>): Promise<T>;
};

export const PRIVATE_PROVIDER = "sharmar-private";
export const DOCUMENT_FIELDS = ["passport_document", "identity_document", "license_document"] as const;
export const OWNER_PROFILE_UID = "api::owner-profile.owner-profile";
export const PRIVATE_URL_PREFIX = "/owner-documents/";
const SAFE_NAME = /^[A-Za-z0-9_.-]+$/;

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  if (result && typeof result === "object" && Array.isArray((result as { rows?: unknown }).rows)) {
    return (result as { rows: Array<Record<string, unknown>> }).rows;
  }
  return [];
}

/** File name inside the uploads folder for a public Strapi url, or null when it is not a plain local upload. */
export function localUploadName(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith("/uploads/")) return null;
  const name = url.slice("/uploads/".length);
  return SAFE_NAME.test(name) && !name.startsWith(".") ? name : null;
}

function formatNames(formats: unknown): string[] {
  let value = formats;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!value || typeof value !== "object") return [];
  return Object.values(value as Record<string, unknown>)
    .map((item) => localUploadName((item as { url?: unknown } | null)?.url))
    .filter((name): name is string => Boolean(name));
}

async function removeQuietly(file: string, problems: string[]) {
  try {
    await fs.unlink(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (code !== "ENOENT") problems.push(`${path.basename(file)}: ${code || "unlink_failed"}`);
  }
}

export type PrivatizeResult = { stored: number; missingOnDisk: number; publicCopiesRemoved: number; problems: string[] };

/**
 * Moves owner documents out of the public uploads folder. Idempotent: files already private are skipped.
 * fileIds limits the work to these files (they must be attached to an owner profile as a document).
 */
export async function privatizeOwnerDocuments(
  knex: Knex,
  uploadsDir: string,
  options: { fileIds?: number[] } = {}
): Promise<PrivatizeResult> {
  const result: PrivatizeResult = { stored: 0, missingOnDisk: 0, publicCopiesRemoved: 0, problems: [] };
  const ids = options.fileIds?.filter((id) => Number.isInteger(id) && id > 0);
  if (options.fileIds && !ids?.length) return result;
  const rows = rowsOf(
    await knex.raw(
      `select distinct f.id, f.url, f.mime, f.formats
         from public.files f
         join public.files_related_mph frm on frm.file_id = f.id
        where frm.related_type = ? and frm.field = any(?::text[])
          and coalesce(f.provider, '') <> ?
          ${ids ? "and f.id = any(?::int[])" : ""}
        order by f.id`,
      [OWNER_PROFILE_UID, [...DOCUMENT_FIELDS], PRIVATE_PROVIDER, ...(ids ? [ids] : [])]
    )
  );

  for (const row of rows) {
    const fileId = Number(row.id);
    const original = localUploadName(row.url);
    const copies = formatNames(row.formats);
    let data: Buffer | null = null;
    if (original) {
      try {
        data = await fs.readFile(path.join(uploadsDir, original));
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
          result.problems.push(`file ${fileId}: ${(error as NodeJS.ErrnoException)?.code || "read_failed"}`);
          continue;
        }
      }
    }
    await knex.transaction(async (trx) => {
      if (data) {
        await trx.raw(
          `insert into public.owner_document_blobs (file_id, data, sha256, size_bytes, mime)
           values (?, ?, ?, ?, ?) on conflict (file_id) do nothing`,
          [fileId, data, createHash("sha256").update(data).digest("hex"), data.length, row.mime ?? null]
        );
      }
      await trx.raw(
        `update public.files
            set url = ?, provider = ?, formats = null, preview_url = null, provider_metadata = null, updated_at = now()
          where id = ?`,
        [`${PRIVATE_URL_PREFIX}${fileId}`, PRIVATE_PROVIDER, fileId]
      );
    });
    if (data) result.stored += 1;
    else result.missingOnDisk += 1;
    for (const name of [original, ...copies].filter((item): item is string => Boolean(item))) {
      const before = result.problems.length;
      await removeQuietly(path.join(uploadsDir, name), result.problems);
      if (result.problems.length === before) result.publicCopiesRemoved += 1;
    }
  }
  return result;
}

export type OwnerDocument = { fileId: number; mime: string; ext: string; data: Buffer };

/** A stored owner document, or a reason why it cannot be shown. */
export async function readOwnerDocument(
  knex: Knex,
  fileId: number
): Promise<{ ok: true; document: OwnerDocument } | { ok: false; code: "document_not_found" | "document_file_missing" }> {
  const row = rowsOf(
    await knex.raw(
      `select f.id, f.mime, f.ext, b.data
         from public.files f
         left join public.owner_document_blobs b on b.file_id = f.id
        where f.id = ?
          and exists (select 1 from public.files_related_mph frm
                       where frm.file_id = f.id and frm.related_type = ? and frm.field = any(?::text[]))`,
      [fileId, OWNER_PROFILE_UID, [...DOCUMENT_FIELDS]]
    )
  )[0];
  if (!row) return { ok: false, code: "document_not_found" };
  if (!row.data) return { ok: false, code: "document_file_missing" };
  return {
    ok: true,
    document: {
      fileId,
      mime: safeDocumentMime(row.mime),
      ext: typeof row.ext === "string" && /^\.[A-Za-z0-9]{1,8}$/.test(row.ext) ? row.ext.toLowerCase() : "",
      data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data as Uint8Array),
    },
  };
}

const VIEWABLE = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

/** Only plain document types are shown inline; anything else is sent as a download. */
export function safeDocumentMime(mime: unknown): string {
  const value = typeof mime === "string" ? mime.trim().toLowerCase() : "";
  return VIEWABLE.has(value) ? value : "application/octet-stream";
}

export function uploadsDirOf(strapi: { dirs?: { static?: { public?: string } } }): string {
  return path.join(strapi.dirs?.static?.public || path.join(process.cwd(), "public"), "uploads");
}
