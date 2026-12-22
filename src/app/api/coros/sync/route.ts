import { createClient } from "@supabase/supabase-js";
import { createClient as createServerClientFromCookies } from "@/lib/supabase/server";
import { accessToken, corosTool, loadAuth } from "@/lib/coros";

export const runtime = "nodejs";
export const maxDuration = 60;

const iso = (yyyymmdd: string) => yyyymmdd.slice(0, 4) + "-" + yyyymmdd.slice(4, 6) + "-" + yyyymmdd.slice(6, 8);

type Row = { activity_kcal?: number; sleep_hours?: number; resting_hr?: number; hrv?: number; stress?: string; steps?: number; sleep_score?: number; sleep_deep?: number; sleep_rem?: number; avg_hr?: number };

// Parst die Text-Outputs der Coros-Tools in tagesweise Werte.
function parseAll(hrvTxt: string, rhrTxt: string, dailyTxt: string, sleepTxt: string, hrTxt: string) {
  const days: Record<string, Row> = {};
  const get = (d: string) => (days[d] ||= {});

  // HRV: Blöcke "YYYY-MM-DD:" gefolgt von "HRV Avg: N ms"
  const hrvRe = /(\d{4}-\d{2}-\d{2}):\s*\n\s*HRV Avg:\s*(\d+)\s*ms/g;
  for (let m; (m = hrvRe.exec(hrvTxt)); ) get(m[1]).hrv = parseInt(m[2], 10);

  // Ruhepuls: "YYYY-MM-DD: N bpm"
  const rhrRe = /(\d{4}-\d{2}-\d{2}):\s*(\d+)\s*bpm/g;
  for (let m; (m = rhrRe.exec(rhrTxt)); ) get(m[1]).resting_hr = parseInt(m[2], 10);

  // Schlafphasen: pro Aufwach-Datum Score + Tief-/REM-Anteil.
  const sleepRe = /(\d{4}-\d{2}-\d{2})\nSleep Score:\s*(\d+)\nMain Sleep:[^\n]*\nDeep Sleep Ratio:\s*(\d+)%\nLight Sleep Ratio:\s*\d+%\nREM Ratio:\s*(\d+)%/g;
  for (let m; (m = sleepRe.exec(sleepTxt)); ) { const r = get(m[1]); r.sleep_score = parseInt(m[2], 10); r.sleep_deep = parseInt(m[3], 10); r.sleep_rem = parseInt(m[4], 10); }

  // Tages-Durchschnitts-Herzfrequenz: "YYYY-MM-DD: N bpm (Min: .., Max: ..)"
  const hrRe = /(\d{4}-\d{2}-\d{2}):\s*(\d+)\s*bpm/g;
  for (let m; (m = hrRe.exec(hrTxt)); ) get(m[1]).avg_hr = parseInt(m[2], 10);

  // Daily Health: Abschnitte "--- YYYYMMDD ---" mit Calories / Total hh h mm min / Stress Avg
  const blocks = dailyTxt.split(/---\s*(\d{8})\s*---/).slice(1);
  for (let i = 0; i < blocks.length; i += 2) {
    const d = iso(blocks[i]); const body = blocks[i + 1] || ""; const row = get(d);
    const cal = body.match(/Calories:\s*([\d,]+)\s*kcal/i);
    if (cal) row.activity_kcal = parseInt(cal[1].replace(/,/g, ""), 10);
    const steps = body.match(/Steps:\s*([\d,]+)/i);
    if (steps) row.steps = parseInt(steps[1].replace(/,/g, ""), 10);
    const sleep = body.match(/Total:\s*(?:(\d+)h)?\s*(?:(\d+)min)?/i);
    if (sleep && (sleep[1] || sleep[2])) row.sleep_hours = Math.round(((parseInt(sleep[1] || "0", 10) * 60 + parseInt(sleep[2] || "0", 10)) / 60) * 100) / 100;
    const avgHr = body.match(/Heart Rate:\s*Avg\s*(\d+)\s*bpm/i);
    if (avgHr) row.avg_hr = parseInt(avgHr[1], 10);
    const stress = body.match(/Stress:\s*Avg\s*(\d+)/i);
    if (stress) row.stress = stress[1];
  }
  return days;
}

// Aktivitäten (querySportRecords) → kompakte Liste für die Wochenziele.
type Act = { id: string; date: string; sport: string; type: string; name: string; start: number; end: number; km: number | null; min: number; hr: number | null; pace: number | null };
const toMin = (t: string) => { const p = t.split(":").map((x) => parseInt(x, 10)); return p.length === 3 ? p[0] * 60 + p[1] + p[2] / 60 : p[0] + (p[1] || 0) / 60; };
function parseActivities(txt: string): Act[] {
  const out: Act[] = [];
  for (const block of txt.split(/\n\s*\d+\.\s+/).slice(1)) {
    const head = block.match(/^(.+?)\s+—\s+(\d{4}-\d{2}-\d{2})/);
    const id = block.match(/LabelId:\s*(\d+)/);
    if (!head || !id) continue;
    const type = head[1].trim();
    const sport = /swim/i.test(type) ? "swim" : /cycl|bike|ride|spin/i.test(type) ? "bike" : /run|jog/i.test(type) ? "run" : /strength|gym|weight/i.test(type) ? "strength" : "other";
    const num = (re: RegExp) => { const m = block.match(re); return m ? m[1] : null; };
    const dur = num(/Duration:\s*([\d:]+)/);
    const km = num(/Distance:\s*([\d.]+)\s*km/i);
    const pm = block.match(/Average Pace:\s*(\d+):(\d{2})/);
    out.push({
      id: id[1], date: head[2], sport, type,
      name: (num(/Location:\s*([^\n]+)/) || type).trim(),
      start: parseInt(num(/startTimestamp=(\d+)/) || "0", 10), end: parseInt(num(/endTimestamp=(\d+)/) || "0", 10),
      km: km ? Number(km) : null, min: dur ? Math.round(toMin(dur) * 10) / 10 : 0,
      hr: num(/Avg HR:\s*(\d+)/) ? parseInt(num(/Avg HR:\s*(\d+)/)!, 10) : null,
      pace: pm ? parseInt(pm[1], 10) * 60 + parseInt(pm[2], 10) : null,
    });
  }
  return out;
}

export async function POST(request: Request) { return run(request); }
export async function GET(request: Request) { return run(request); }

async function run(request: Request) {
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const key = new URL(request.url).searchParams.get("key") || "";
  const provided = bearer || key;
  const a0 = await loadAuth();
  const envSecret = process.env.CRON_SECRET || null;   // von Vercel-Cron automatisch als Bearer geschickt
  const dbSecret = a0?.sync_secret || null;             // für manuellen Test ohne Vercel-Env
  let ok = (!!envSecret && provided === envSecret) || (!!dbSecret && provided === dbSecret);
  // Alternativ: eingeloggter App-Nutzer (Manueller Sync-Button) darf synchronisieren.
  if (!ok) {
    try { const sb = await createServerClientFromCookies(); const { data: { user } } = await sb.auth.getUser(); if (user && user.id === process.env.HEALTH_SYNC_USER_ID) ok = true; } catch { /* keine Session */ }
  }
  if (!ok) return Response.json({ error: "unauthorized" }, { status: 401 });

  let token: string;
  try { token = await accessToken(); }
  catch (e) { return Response.json({ error: "coros_not_connected", detail: String(e) }, { status: 400 }); }

  // Jedes Tool einzeln absichern: COROS benennt/entfernt MCP-Tools gelegentlich (Dez 2026:
  // queryRestingHeartRate, querySleepData, queryAvgHeartRate, queryRecoveryStatus,
  // queryFitnessAssessmentOverview, queryTrainingLoadAssessment entfallen → queryEvoLab).
  const failed: string[] = [];
  const safe = async (name: string, args: Record<string, unknown>) => {
    try { return await corosTool(token, name, args); }
    catch (e) { failed.push(name); console.error("[coros-sync]", name, String(e)); return ""; }
  };

  // Kern: Schritte, Aktiv-kcal, Ø-Puls (Tageswerte). Ohne die ist der Sync wertlos.
  let dailyTxt = "";
  try { dailyTxt = await corosTool(token, "queryDailyHealthData", { days: 30 }); }
  catch (e) { return Response.json({ error: "coros_query_failed", detail: String(e) }, { status: 502 }); }
  // Optional: Schlaf-HRV (max. 7 Tage) — Uhr wird nachts meist nicht getragen.
  const hrvTxt = await safe("querySleepHrv", { days: 7 });
  const rhrTxt = "", sleepTxt = "", hrTxt = "";

  const days = parseAll(hrvTxt, rhrTxt, dailyTxt, sleepTxt, hrTxt);
  const userId = process.env.HEALTH_SYNC_USER_ID!;
  const rows = Object.entries(days)
    .filter(([, r]) => r.activity_kcal != null || r.sleep_hours != null || r.resting_hr != null || r.hrv != null || r.steps != null || r.sleep_score != null || r.avg_hr != null)
    .map(([date, r]) => ({ user_id: userId, date, source: "coros", ...r }));

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  if (rows.length) {
    const { error } = await supabase.from("daily_context").upsert(rows, { onConflict: "user_id,date" });
    if (error) return Response.json({ error: "db_write_failed", detail: error.message }, { status: 500 });
  }

  // Aktuelle Kennzahlen (Recovery, Fitness/VO2max, Rennprognosen) als Snapshot.
  let snapshotSaved = false;
  try {
    const fitTxt = await safe("queryEvoLab", { section: "overview" });
    const g = (txt: string, re: RegExp) => { const m = txt.match(re); return m ? m[1].trim() : null; };
    const recovery = null;
    const vo2 = g(fitTxt, /VO2max:\s*([\d.]+)/i);
    const fitness = {
      vo2max: vo2 ? Number(vo2) : null,
      runningLevel: g(fitTxt, /Running Level:\s*([\d.]+)/i),
      threshold: g(fitTxt, /Threshold Pace:\s*([^\n]+)/i),
      pred5k: g(fitTxt, /5\s*km Prediction:\s*([^\n]+)/i),
      pred10k: g(fitTxt, /10\s*km Prediction:\s*([^\n]+)/i),
      predHM: g(fitTxt, /Half Marathon Prediction:\s*([^\n]+)/i),
      predM: g(fitTxt, /(?<!Half )Marathon Prediction:\s*([^\n]+)/i),
      thresholdHr: g(fitTxt, /Threshold HR:\s*(\d+)/i),
    };
    let profile = null;
    try {
      const uiTxt = await safe("queryUserInfo", {});
      const bday = g(uiTxt, /Birthday:\s*(\d{4}-\d{2}-\d{2})/i);
      profile = { birthday: bday, height: g(uiTxt, /Height:\s*([\d.]+)/i), weight: g(uiTxt, /Weight:\s*([\d.]+)/i) };
    } catch { /* profil optional */ }
    // Trainingsbelastung (neuester Tag): Kurz-/Langzeit-Load + Ratio + Bewertung.
    let load: unknown = null;
    try {
      const loadTxt = await safe("queryEvoLab", { section: "trainingLoad", days: 3 });
      const st = g(loadTxt, /Short-Term Load:\s*(\d+)/i);
      if (st) load = { comment: g(loadTxt, /Comment:\s*([^\n]+)/i), short: parseInt(st, 10), long: parseInt(g(loadTxt, /Long-Term Load:\s*(\d+)/i) || "0", 10), ratio: g(loadTxt, /Load Ratio:\s*([\d.]+)/i) };
    } catch { /* Load optional */ }
    // Fällt ein Tool aus, die letzten bekannten Werte behalten statt mit null zu überschreiben.
    const { data: prevRow } = await supabase.from("coros_snapshot").select("data").eq("user_id", userId).maybeSingle();
    const prev = (prevRow?.data || {}) as Record<string, unknown>;
    if (fitness.vo2max == null && prev.fitness) Object.assign(fitness, prev.fitness);
    const pf = (prev.fitness || {}) as Record<string, string | null>;
    if (!fitness.thresholdHr && pf.thresholdHr) fitness.thresholdHr = pf.thresholdHr; // nicht immer im Overview enthalten
    if (!profile?.birthday && prev.profile) profile = prev.profile as typeof profile;
    if (!load && prev.load) load = prev.load;
    // Aktivitäten der letzten 3 Wochen frisch holen, ältere aus dem alten Snapshot behalten (max. 1 Jahr).
    const ymd = (dt: Date) => `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, "0")}${String(dt.getDate()).padStart(2, "0")}`;
    const from = new Date(); from.setDate(from.getDate() - 21);
    const actTxt = await safe("querySportRecords", { startDate: ymd(from), endDate: ymd(new Date()), limit: 200 });
    const fresh = actTxt ? parseActivities(actTxt) : null;
    const prevActs = (Array.isArray(prev.activities) ? prev.activities : []) as Act[];
    let activities = prevActs;
    if (fresh) {
      const cut = from.toISOString().slice(0, 10), keep = new Date(); keep.setDate(keep.getDate() - 366);
      const keepIso = keep.toISOString().slice(0, 10);
      activities = [...fresh, ...prevActs.filter((a) => a.date < cut && a.date >= keepIso && !fresh.some((f) => f.id === a.id))].sort((a, b) => b.start - a.start);
    }
    const data = { recovery, fitness, profile, load, activities, access_expires: a0?.access_expires ?? null, synced_at: Date.now() };
    await supabase.from("coros_snapshot").upsert({ user_id: userId, data, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    snapshotSaved = true;
  } catch { /* Snapshot ist optional — Tagesdaten sind das Wichtige */ }

  return Response.json({ ok: true, synced: rows.length, days: rows.map((r) => r.date), snapshot: snapshotSaved, failed });
}
