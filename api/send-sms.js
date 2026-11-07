// Vercel Serverless Function: /api/send-sms
// Required Vercel Environment Variables:
// SUPABASE_URL, SUPABASE_ANON_KEY, SENDMYSMS_USER, SENDMYSMS_KEY
//
// This endpoint accepts only a signed-in club administrator. It reads the
// recipient phone number from member_profiles; it never trusts a phone number
// supplied by the browser.

const SMS_ENDPOINT = "https://sendmysms.net/api.php";

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ success: false, error: "Method not allowed." });
  }

  const {
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    SENDMYSMS_USER,
    SENDMYSMS_KEY
  } = process.env;

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SENDMYSMS_USER || !SENDMYSMS_KEY) {
    return res.status(500).json({
      success: false,
      error: "SMS server configuration is incomplete. Check Vercel Environment Variables."
    });
  }

  const authHeader = req.headers.authorization || "";
  const accessToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!accessToken) {
    return res.status(401).json({ success: false, error: "Admin authentication is required." });
  }

  const userId = String(req.body?.user_id || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return res.status(400).json({ success: false, error: "A valid member user_id is required." });
  }

  const baseUrl = SUPABASE_URL.replace(/\/+$/, "");
  const headers = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: "Bearer " + accessToken
  };

  try {
    // Verify the caller's access token with Supabase Auth.
    const authResponse = await fetch(baseUrl + "/auth/v1/user", { headers });
    if (!authResponse.ok) {
      return res.status(401).json({ success: false, error: "Admin session is invalid or expired." });
    }
    const caller = await authResponse.json();

    // Confirm the caller has the admin role in club_roles.
    const roleUrl = new URL(baseUrl + "/rest/v1/club_roles");
    roleUrl.searchParams.set("select", "role");
    roleUrl.searchParams.set("user_id", "eq." + caller.id);
    roleUrl.searchParams.set("limit", "1");

    const roleResponse = await fetch(roleUrl, { headers });
    if (!roleResponse.ok) {
      return res.status(403).json({ success: false, error: "Could not verify administrator permissions." });
    }
    const roles = await roleResponse.json();
    if (!Array.isArray(roles) || roles[0]?.role !== "admin") {
      return res.status(403).json({ success: false, error: "Only club administrators can send approval SMS." });
    }

    // Fetch the approved member's phone from the database, not from the client.
    const memberUrl = new URL(baseUrl + "/rest/v1/member_profiles");
    memberUrl.searchParams.set("select", "id,full_name,mobile,status");
    memberUrl.searchParams.set("id", "eq." + userId);
    memberUrl.searchParams.set("limit", "1");

    const memberResponse = await fetch(memberUrl, { headers });
    if (!memberResponse.ok) {
      return res.status(403).json({ success: false, error: "Could not read the member's registration details. Check admin SELECT access." });
    }

    const rows = await memberResponse.json();
    const member = Array.isArray(rows) ? rows[0] : null;

    if (!member) {
      return res.status(404).json({ success: false, error: "Member profile was not found." });
    }
    if (member.status !== "approved") {
      return res.status(409).json({ success: false, error: "This member is not approved yet." });
    }

    const phone = String(member.mobile || "").trim();
    if (!phone) {
      return res.status(400).json({ success: false, error: "The member has no mobile number in their profile." });
    }

    const memberName = String(member.full_name || "Member").trim();
    const message =
      "Congratulations" + memberName +
      "! Your Omkar Club Membership has been approved by Publicity Secretary & Administrator (ULLAS NANDI). You can now log in to your Member Account.
-Omkar Club, Sherpur";

    // Provider documentation permits POST with user, key, to and msg.
    const smsBody = new URLSearchParams({
      user: SENDMYSMS_USER,
      key: SENDMYSMS_KEY,
      to: phone,
      msg: message
    });

    const smsResponse = await fetch(SMS_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: smsBody.toString()
    });

    const providerText = (await smsResponse.text()).trim();

    if (!smsResponse.ok) {
      console.error("SendMySMS HTTP error:", smsResponse.status, providerText.slice(0, 500));
      return res.status(502).json({ success: false, error: "SMS provider returned HTTP " + smsResponse.status + "." });
    }

    // The supplied API screenshot documents the parameters and endpoint,
    // but not the provider's exact success/error response format.
    // Surface the provider response for troubleshooting if the request fails.
    if (/^(error|failed|failure|invalid|unauthori[sz]ed)\b/i.test(providerText)) {
      console.error("SendMySMS provider rejected request:", providerText.slice(0, 500));
      return res.status(502).json({ success: false, error: "SMS provider response: " + providerText.slice(0, 250) });
    }

    return res.status(200).json({
      success: true,
      message: "SMS request accepted by the provider.",
      provider_response: providerText.slice(0, 250)
    });
  } catch (error) {
    console.error("SendMySMS endpoint error:", error);
    return res.status(500).json({
      success: false,
      error: "Could not send SMS. Check the Vercel function logs."
    });
  }
};
