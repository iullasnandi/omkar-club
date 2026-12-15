import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function normalizeBangladeshPhone(value: string): string {
  const phone = value.replace(/[\s-]/g, "");
  if (phone.startsWith("+880") && /^\+8801[3-9]\d{8}$/.test(phone)) return phone;
  if (phone.startsWith("880") && /^8801[3-9]\d{8}$/.test(phone)) return "+" + phone;
  if (phone.startsWith("01") && /^01[3-9]\d{8}$/.test(phone)) return "+88" + phone;
  throw new Error("Invalid Bangladesh mobile number.");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const nishchitKey = Deno.env.get("NISHCHIT_API_KEY");
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !nishchitKey) {
      return jsonResponse({ error: "SMS service is not configured." }, 500);
    }

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return jsonResponse({ error: "Authentication required." }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return jsonResponse({ error: "Invalid or expired session." }, 401);

    const { data: role, error: roleError } = await userClient
      .from("club_roles").select("role").eq("user_id", authData.user.id).maybeSingle();
    if (roleError) throw roleError;
    if (role?.role !== "admin") return jsonResponse({ error: "Administrator access required." }, 403);

    let body: { request_id?: string };
    try { body = await req.json(); } catch { return jsonResponse({ error: "Invalid JSON body." }, 400); }
    const requestId = String(body.request_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return jsonResponse({ error: "Invalid request ID." }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: request, error: requestError } = await adminClient
      .from("member_card_requests").select("id,member_id,status").eq("id", requestId).maybeSingle();
    if (requestError) throw requestError;
    if (!request || request.status !== "printed") {
      return jsonResponse({ error: "Card request not found or not marked printed." }, 409);
    }

    const { data: profile, error: profileError } = await adminClient
      .from("member_profiles").select("full_name,mobile,phone").eq("id", request.member_id).maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return jsonResponse({ error: "Member profile not found." }, 404);
    const rawPhone = profile.mobile || profile.phone || "";
    if (!rawPhone) return jsonResponse({ error: "Member mobile number is missing." }, 422);
    const phone = normalizeBangladeshPhone(rawPhone);
    const memberName = String(profile.full_name || "Member").trim();
    const smsBody = `Hey ${memberName}, your membership card is ready for collection.`;

    // The unique request_id constraint prevents a second SMS claim for the same card request.
    const { error: claimError } = await adminClient.from("member_card_sms_logs").insert({
      request_id: requestId,
      member_id: request.member_id,
      phone,
      status: "sending",
    });
    if (claimError) {
      if (claimError.code === "23505") {
        const { data: existing } = await adminClient.from("member_card_sms_logs")
          .select("status").eq("request_id", requestId).maybeSingle();
        return jsonResponse({
          success: existing?.status === "sent",
          duplicate: true,
          message: existing?.status === "sent" ? "SMS already sent for this request." : "SMS sending was already claimed; not sending a duplicate.",
        });
      }
      throw claimError;
    }

    const smsResponse = await fetch("https://api.nishchit.tech/v1/messages", {
      method: "POST",
      headers: { Authorization: `Bearer ${nishchitKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ to: phone, body: smsBody }),
    });
    const providerResponse = await smsResponse.text();

    if (!smsResponse.ok) {
      await adminClient.from("member_card_sms_logs").update({
        status: "failed", provider_response: providerResponse, updated_at: new Date().toISOString(),
      }).eq("request_id", requestId);
      return jsonResponse({ error: "Nishchit SMS request failed.", provider_status: smsResponse.status }, 502);
    }

    const { error: logError } = await adminClient.from("member_card_sms_logs").update({
      status: "sent", provider_response: providerResponse, sent_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("request_id", requestId);
    if (logError) console.error("SMS accepted but log update failed:", logError);

    console.info("Membership card SMS accepted:", requestId, memberName);
    return jsonResponse({ success: true, request_id: requestId, message: "SMS accepted by Nishchit." });
  } catch (error) {
    console.error("Card SMS error:", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Unknown error." }, 500);
  }
});
