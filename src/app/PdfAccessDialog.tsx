import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { DocumentDialog } from "./DocumentDialog";

type Prompt = "password" | "retry" | "protection" | "print";
export type AskPdfAccess = (prompt: Prompt) => Promise<string | null>;

export function usePdfAccessDialog(stage: RefObject<HTMLDivElement | null>) {
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const resolve = useRef<((answer: string | null) => void) | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const request: AskPdfAccess = useCallback(
    (next: Prompt) =>
      new Promise<string | null>((answer) => {
        if (resolve.current) return answer(null);
        resolve.current = answer;
        setPrompt(next);
      }),
    [],
  );
  useEffect(
    () => () => {
      resolve.current?.(null);
      resolve.current = null;
    },
    [],
  );
  const finish = (answer: string | null) => {
    if (input.current) input.current.value = "";
    resolve.current?.(answer);
    resolve.current = null;
    setPrompt(null);
  };
  const password = prompt === "password" || prompt === "retry";
  const printing = prompt === "print";
  return {
    request,
    dialog: prompt && (
      <DocumentDialog
        returnFocus={stage}
        title={
          password
            ? "PDF öffnen"
            : printing
              ? "Mit Annotationen als PDF drucken?"
              : "Beilage übernehmen?"
        }
        description={
          password
            ? prompt === "retry"
              ? "Das Öffnungspasswort war falsch. Erneut versuchen oder abbrechen."
              : "Diese PDF benötigt zum Lesen ein Öffnungspasswort. Es bleibt nur für diese Sitzung auf dem Gerät."
            : printing
              ? "Die Markierungen sind in der Druckkopie sichtbar, aber nicht einzeln editierbar. Formularfelder verlieren ihre Interaktivität. Die Druckausgabe übernimmt weder Passwortschutz noch digitale Signaturen. Je nach Gerät im Druckdialog „Als PDF speichern“ und 100 % wählen."
              : "Die Beilage ist verschlüsselt. Ihre Seiten übernehmen den Schutz des Zieldokuments und sind bei einem ungeschützten Ziel ohne Passwort lesbar."
        }
        onCancel={() => finish(null)}
      >
        <form
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            finish(input.current?.value ?? "");
          }}
        >
          {password && (
            <label>
              Öffnungspasswort
              <input
                className="pdf-password"
                ref={input}
                type="password"
                autoComplete="off"
                required
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
          )}
          <div className="document-discard-actions">
            <button type="button" onClick={() => finish(null)}>
              Abbrechen
            </button>
            <button type="submit" className="primary">
              {password ? "Öffnen" : printing ? "Drucken" : "Einfügen"}
            </button>
          </div>
        </form>
      </DocumentDialog>
    ),
  };
}
