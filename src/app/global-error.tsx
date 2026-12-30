"use client";

import "./globals.css";
import ErrorView from "./error-view";

// Letztes Sicherheitsnetz, falls sogar das Root-Layout abstürzt.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="de">
      <body style={{ margin: 0, background: "var(--bg, #f2f2f7)" }}>
        <ErrorView error={error} reset={reset} kind="global" />
      </body>
    </html>
  );
}
