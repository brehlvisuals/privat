"use client";

import { useEffect, useState } from "react";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

const H = {
  bg: "#000000",
  card: "#1C1C1E",
  line: "rgba(84,84,88,0.45)",
  text: "#FFFFFF",
  sub: "rgba(235,235,245,0.6)",
  blue: "#7D7AFF",
  up: "#30D158",
  down: "#FF453A",
};

const input: React.CSSProperties = {
  width: "100%",
  padding: "13px 14px",
  borderRadius: 12,
  border: "1px solid " + H.line,
  background: "rgba(255,255,255,0.04)",
  color: H.text,
  fontSize: 15,
  boxSizing: "border-box",
  outline: "none",
  marginBottom: 10,
};

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [msg, setMsg] = useState("");
  const [step, setStep] = useState<"login" | "check" | "newpw" | "done">("login");

  // Rückkehr aus der Login-Mail: Die Anmeldung steckt hinter dem # in der Adresse und gilt in jedem Browser.
  useEffect(() => {
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    const failed = hash.has("error") || new URLSearchParams(window.location.search).has("error");
    if (!access_token && !failed) return;
    window.history.replaceState(null, "", "/login"); // Zugangsdaten sofort aus der Adresszeile nehmen
    const expired = () => { setStep("login"); setMsg("Der Link ist abgelaufen oder wurde schon benutzt. Fordere unten einen neuen an und nimm die neueste Mail."); };
    (async () => {
      if (!access_token || !refresh_token) return expired();
      setStep("check");
      const { data, error } = await createClient().auth.setSession({ access_token, refresh_token });
      if (error || !data.user) return expired();
      setEmail(data.user.email || "");
      setStep("newpw");
    })();
  }, []);

  const savePw = async () => {
    if (pw.length < 6 || busy) return;
    setBusy(true); setMsg("");
    const { error } = await createClient().auth.updateUser({ password: pw });
    setBusy(false);
    // Dasselbe Passwort wie bisher ist kein Fehler: Es gilt ja.
    if (error && error.code !== "same_password") { setMsg("Das hat nicht geklappt: " + error.message); return; }
    setStep("done");
  };

  const login = async () => {
    if (!email.trim() || !pw || busy) return;
    setBusy(true); setMsg("");
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
    setBusy(false);
    if (error) { setMsg("E-Mail oder Passwort falsch. Passwort vergessen? Dann unten den Link per Mail anfordern."); return; }
    window.location.assign("/");
  };

  const sendLink = async () => {
    if (!email.trim() || busy) return;
    setBusy(true); setMsg("");
    // Bewusst ohne PKCE: Sonst gilt der Link nur in dem Browser, in dem er angefordert wurde (App ≠ Safari ≠ Mail-App).
    const supabase = createPlainClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "perfos-link" },
    });
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/callback`, shouldCreateUser: false },
    });
    setBusy(false);
    if (error) {
      const rl = (error.status === 429) || /rate limit/i.test(error.message || "");
      if (error.code === "otp_disabled" || /signups not allowed/i.test(error.message || "")) { setMsg("Zu dieser E-Mail gibt es kein Konto. Prüf die Adresse."); return; }
      setMsg(rl ? "Zu viele Login-Mails in kurzer Zeit (Server-Limit). Warte ~30–60 Min und versuch es dann EINMAL erneut — jeder weitere Klick verlängert die Sperre." : "Konnte den Link nicht senden — nochmal versuchen.");
      return;
    }
    setSent(true);
  };

  return (
    <div style={{ minHeight: "100dvh", background: "#000", color: H.text, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif", padding: 20 }}>
      <div style={{ width: "100%", maxWidth: 360 }}>
        <div style={{ fontSize: 34, fontWeight: 700, letterSpacing: "-0.012em" }}>Performance OS</div>
        <div style={{ fontSize: 15, color: H.sub, margin: "6px 0 26px" }}>Dein privates Training- & Ernährungs-Hub</div>

        {step === "check" ? (
          <div style={{ color: H.sub, fontSize: 15 }}>Einen Moment …</div>
        ) : step === "newpw" ? (
          <form onSubmit={(e) => { e.preventDefault(); savePw(); }}>
            <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 12 }}>Neues Passwort festlegen</div>
            <input type="email" name="email" value={email} readOnly aria-label="E-Mail" autoComplete="username" style={{ ...input, color: H.sub }} />
            <input type="password" name="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Neues Passwort (min. 6 Zeichen)" minLength={6} autoComplete="new-password" style={input} />
            <button type="submit" disabled={busy || pw.length < 6}
              style={{ width: "100%", padding: 14, borderRadius: 13, border: "none", background: busy || pw.length < 6 ? H.card : H.blue, color: busy || pw.length < 6 ? H.sub : "#fff", fontWeight: 750, fontSize: 15, cursor: busy ? "default" : "pointer" }}>
              {busy ? "…" : "Passwort speichern"}
            </button>
            {msg && <div role="alert" style={{ fontSize: 13, color: H.down, marginTop: 10, lineHeight: 1.5 }}>{msg}</div>}
          </form>
        ) : step === "done" ? (
          <div style={{ background: H.card, border: "1px solid " + H.line, borderRadius: 16, padding: 20, fontSize: 14.5, lineHeight: 1.55 }}>
            <div style={{ color: H.up, fontWeight: 750, marginBottom: 6 }}>Passwort gespeichert</div>
            Öffne jetzt die App auf deinem Home-Bildschirm und melde dich mit <b>{email}</b> und dem neuen Passwort an.
            <a href="/" style={{ display: "block", marginTop: 14, color: H.blue, fontWeight: 650, textDecoration: "none" }}>Oder hier im Browser weiter</a>
          </div>
        ) : sent ? (
          <div style={{ background: H.card, border: "1px solid " + H.line, borderRadius: 16, padding: 20, fontSize: 14.5, lineHeight: 1.55 }}>
            <div style={{ color: H.up, fontWeight: 750, marginBottom: 6 }}>Check deine Mails 📬</div>
            Login-Link an <b>{email}</b> geschickt. Öffne ihn auf irgendeinem Gerät, danach legst du direkt ein neues Passwort fest.
          </div>
        ) : (
          <>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-Mail" autoComplete="username" style={input} />
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") login(); }} placeholder="Passwort" autoComplete="current-password" style={input} />
            <button onClick={login} disabled={busy || !email.trim() || !pw}
              style={{ width: "100%", padding: 14, borderRadius: 13, border: "none", background: busy || !email.trim() || !pw ? H.card : H.blue, color: busy || !email.trim() || !pw ? H.sub : "#fff", fontWeight: 750, fontSize: 15, cursor: busy ? "default" : "pointer" }}>
              {busy ? "…" : "Anmelden"}
            </button>
            {msg && <div style={{ fontSize: 13, color: H.down, marginTop: 10, lineHeight: 1.5 }}>{msg}</div>}
            <div style={{ height: 1, background: H.line, margin: "20px 0" }} />
            <button onClick={sendLink} disabled={busy || !email.trim()}
              style={{ width: "100%", padding: 12, borderRadius: 12, border: "1px solid " + H.line, background: "transparent", color: H.text, fontWeight: 650, fontSize: 14, cursor: busy ? "default" : "pointer" }}>
              Passwort vergessen? Link per Mail
            </button>
            <div style={{ fontSize: 12, color: H.sub, marginTop: 14, lineHeight: 1.5 }}>
              Oben die E-Mail eintragen. Über den Link in der Mail legst du dann ein neues Passwort fest.
            </div>
          </>
        )}
      </div>
    </div>
  );
}
