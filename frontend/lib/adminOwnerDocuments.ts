// Link the admin site uses to open an owner document. Documents are served only through the admin session
// (audit 24.12.2026), never by their stored address.
export function ownerDocumentHref(document: { id?: unknown } | null | undefined): string | null {
  const id = typeof document?.id === "number" ? document.id : Number(document?.id);
  return Number.isInteger(id) && id > 0 ? `/api/admin/owner-documents/${id}` : null;
}
