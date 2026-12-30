import type { DocumentPermission, PDFDocument } from "mupdf";

export class PdfChallenge extends Error {
  constructor(readonly kind: "password" | "protection") {
    super(
      kind === "password"
        ? "Öffnungspasswort erforderlich."
        : "Die Beilage übernimmt den Schutz des Zieldokuments.",
    );
  }
}

/** Worker-local credentials. Never put the password in a command, an editor
 * snapshot, a persisted preference or an error. A fresh document needs a fresh
 * authentication, including the validation pass after incremental export. */
export class PdfAccess {
  readonly encrypted: boolean;
  readonly owner: boolean;
  #password: string;
  constructor(
    private readonly doc: PDFDocument,
    password = "",
  ) {
    this.encrypted = !doc.getTrailer().get("Encrypt").isNull();
    this.#password = password;
    // needsPassword() also tries an empty password in MuPDF. Calling it after
    // successful authentication can invalidate the current session.
    const auth = this.encrypted ? doc.authenticatePassword(password) : 1;
    if (!auth) throw new PdfChallenge("password");
    this.owner = (auth & 4) !== 0;
  }
  allows(permission: DocumentPermission) {
    // hasPermission reflects the user bits even for authenticated owners.
    return this.owner || this.doc.hasPermission(permission);
  }
  reopen(doc: PDFDocument) {
    let other: PdfAccess;
    try {
      other = new PdfAccess(doc, this.#password);
    } catch {
      throw new Error(
        "Die verschlüsselte PDF konnte nicht überprüft werden. Speichern abgebrochen.",
      );
    }
    const original = this.doc.getTrailer(),
      saved = doc.getTrailer();
    if (
      other.encrypted !== this.encrypted ||
      other.owner !== this.owner ||
      (this.encrypted &&
        (original.get("Encrypt").resolve().toString() !==
          saved.get("Encrypt").resolve().toString() ||
          original.get("ID", 0).toString() !== saved.get("ID", 0).toString()))
    )
      throw new Error(
        "Die PDF-Verschlüsselung oder die Rechte konnten nicht bestätigt werden. Speichern abgebrochen.",
      );
    return other;
  }
}
