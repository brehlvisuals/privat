import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

// Rückkehr aus der Login-Mail. Neue Links bringen die Anmeldung hinter dem # mit: Das sieht nur der Browser,
// er nimmt es bei der Weiterleitung nach /login mit (siehe login/page.tsx). Links mit ?code= sind die alte Art.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(origin);
    }
  }
  return NextResponse.redirect(`${origin}/login${code || searchParams.has("error") ? "?error=auth" : ""}`);
}
