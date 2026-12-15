import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

type RequestBody = {
  request_id?: string;
  status?: "approved" | "rejected" | "printed";
};

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

async function idempotencyKey(requestId: string, status: string): Promise<string> {
  const bytes = new TextEncoder().encode(
    `omkar-club-card-request-${requestId}-${status}`
  );
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const short = new Uint8Array(digest).slice(0, 16);
  short[6] = (short[6] & 0x0f) | 0x40;
  short[8] = (short[8] & 0x3f) | 0x80;
  const hex = Array.from(short)
    .map(value => value.toString(16).padStart(2, "0"))
    .join("");

  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const appId = Deno.env.get("ONESIGNAL_APP_ID");
    const restApiKey = Deno.env.get("ONESIGNAL_REST_API_KEY");

    if (!supabaseUrl || !anonKey || !serviceRoleKey || !appId || !restApiKey) {
      console.error("Required Supabase or OneSignal environment variables are missing.");
      return jsonResponse({ error: "Notification service is not configured." }, 500);
    }

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentication required." }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userData, error: userError } = await userClient.auth.getUser();
    if (userError || !userData.user) {
      return jsonResponse({ error: "Invalid or expired session." }, 401);
    }

    // Match the same administrator source used by admin-dashboard.html.
    const { data: role, error: roleError } = await userClient
      .from("club_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (roleError) {
      console.error("Administrator role lookup failed:", roleError);
      return jsonResponse({ error: "Could not verify administrator access." }, 500);
    }

    if (role?.role !== "admin") {
      return jsonResponse({ error: "Administrator access required." }, 403);
    }

    let body: RequestBody;
    try {
      body = await req.json() as RequestBody;
    } catch {
      return jsonResponse({ error: "Request body must be valid JSON." }, 400);
    }

    const requestId = String(body.request_id || "");
    const status = body.status;

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
      return jsonResponse({ error: "Invalid request ID." }, 400);
    }

    if (status !== "approved" && status !== "rejected" && status !== "printed") {
      return jsonResponse({
        error: "Unsupported card request notification status.",
      }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: request, error: requestError } = await adminClient
      .from("member_card_requests")
      .select("id,member_id,status")
      .eq("id", requestId)
      .maybeSingle();

    if (requestError) throw requestError;

    if (!request || request.status !== status) {
      return jsonResponse({
        error: "Request not found or its current status does not match.",
      }, 409);
    }

    const recipientId = String(request.member_id || "");
    if (!recipientId) {
      return jsonResponse({ error: "Request has no member ID." }, 400);
    }

    const key = await idempotencyKey(requestId, status);
    const message = status === "approved"
      ? "Your membership card request has been approved!"
      : status === "rejected"
        ? "Your membership card request has been rejected. You can submit a new request."
        : "Your membership card is ready for collection.";

    const response = await fetch("https://api.onesignal.com/notifications?c=push", {
      method: "POST",
      headers: {
        "Authorization": `Key ${restApiKey}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify({
        app_id: appId,
        target_channel: "push",
        include_aliases: { external_id: [recipientId] },
        headings: { en: "Omkar Club | Membership Card" },
        contents: { en: message },
        existing_android_channel_id: "omkar_high_alerts",
        priority: 10,
        data: {
          type: "card_request",
          request_id: requestId,
          status,
        },
        idempotency_key: key,
      }),
    });

    const raw = await response.text();
    let responseData: unknown;
    try {
      responseData = JSON.parse(raw);
    } catch {
      responseData = { response: raw };
    }

    if (!response.ok) {
      console.error(
        "OneSignal card request notification failed:",
        response.status,
        responseData,
      );
      return jsonResponse({
        error: "OneSignal rejected the card request notification.",
        status: response.status,
        details: responseData,
      }, 502);
    }

    console.info("Card request notification sent:", requestId, status);
    return jsonResponse({
      success: true,
      request_id: requestId,
      status,
      onesignal: responseData,
    });
  } catch (error) {
    console.error("Card request notification function failed:", error);
    return jsonResponse({ error: "Internal server error." }, 500);
  }
});
