import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { success: false, error: "Method not allowed." });

  const smsUser = Deno.env.get("SENDMYSMS_USER");
  const smsKey = Deno.env.get("SENDMYSMS_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  // Supabase injects SUPABASE_PUBLISHABLE_KEYS on newer projects.
  // Older projects may expose SUPABASE_ANON_KEY instead.
  let supabasePublicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const publishableKeysRaw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (!supabasePublicKey && publishableKeysRaw) {
    try {
      const publishableKeys = JSON.parse(publishableKeysRaw);
      supabasePublicKey = publishableKeys.default || Object.values(publishableKeys)[0] || "";
    } catch {
      // Fall back to the legacy anon key below.
    }
  }

  if (!smsUser || !smsKey || !supabaseUrl || !supabasePublicKey) {
    return json(500, { success: false, error: "Function secrets are incomplete. Check Supabase Edge Function Secrets." });
  }

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) {
    return json(401, { success: false, error: "Please sign in as an administrator." });
  }

  let body: { user_id?: string };
  try {
    body = await req.json();
  } catch {
    return json(400, { success: false, error: "Invalid JSON request." });
  }

  const userId = String(body.user_id || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return json(400, { success: false, error: "A valid member user_id is required." });
  }

  // Use the caller's JWT so Supabase RLS policies remain in effect.
  const supabase = createClient(supabaseUrl, supabasePublicKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) {
      return json(401, { success: false, error: "Admin session is invalid or expired." });
    }

    const { data: role, error: roleError } = await supabase
      .from("club_roles")
      .select("role")
      .eq("user_id", userData.user.id)
      .maybeSingle();

    if (roleError) {
      console.error("Admin role lookup failed:", roleError.message);
      return json(403, { success: false, error: "Could not verify admin role. Check club_roles SELECT policy." });
    }
    if (role?.role !== "admin") {
      return json(403, { success: false, error: "Only club administrators can send approval SMS." });
    }

    const { data: member, error: memberError } = await supabase
      .from("member_profiles")
      .select("id,full_name,mobile,status")
      .eq("id", userId)
      .maybeSingle();

    if (memberError) {
      console.error("Member lookup failed:", memberError.message);
      return json(403, { success: false, error: "Could not read member profile. Check admin SELECT policy on member_profiles." });
    }
    if (!member) return json(404, { success: false, error: "Member profile not found." });
    if (member.status !== "approved") {
      return json(409, { success: false, error: "This member is not approved yet." });
    }

    const phone = String(member.mobile || "").trim();
    if (!phone) return json(400, { success: false, error: "No mobile number was saved for this member." });

    const message =
      "Your Omkar Club Membership has been approved by Publicity Secretary & Administrator (ULLAS NANDI). You can now log in to your Member Account.\\n-Omkar Club, Sherpur";

    const params = new URLSearchParams({
      user: smsUser,
      key: smsKey,
      to: phone,
      msg: message,
    });

    const smsResponse = await fetch("https://sendmysms.net/api.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });

    const providerText = (await smsResponse.text()).trim();
    console.log("SendMySMS HTTP Status:", smsResponse.status);
console.log("SendMySMS Provider Response:", providerText);
    if (!smsResponse.ok) {
      console.error("SendMySMS HTTP failure:", smsResponse.status, providerText.slice(0, 400));
      return json(502, { success: false, error: `SMS provider returned HTTP ${smsResponse.status}.` });
    }

    // Provider documentation supplied so far does not specify its exact
    // success response format. Return the provider response for diagnostics.
    if (/^(error|failed|failure|invalid|unauthori[sz]ed)\b/i.test(providerText)) {
      console.error("SendMySMS rejected request:", providerText.slice(0, 400));
      return json(502, { success: false, error: `SendMySMS response: ${providerText.slice(0, 200)}` });
    }

    return json(200, {
      success: true,
      message: "SMS request sent to provider.",
      provider_response: providerText.slice(0, 200),
    });
  } catch (error) {
    console.error("send-sms function error:", error);
    return json(500, { success: false, error: "SMS function failed. Check Supabase Edge Function Logs." });
  }
});
