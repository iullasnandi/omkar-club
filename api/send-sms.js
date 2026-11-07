export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    // req.body string হলে parse করে নেওয়া
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { to, message, api_key } = body || {};

    if (!api_key || !to) {
      return res.status(400).json({ error: 'Missing api_key or phone number' });
    }

    const response = await fetch("https://sendmysms.net/api/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        api_key: api_key,
        to: to,
        message: message
      })
    });

    const responseText = await response.text();
    let data;
    try {
      data = JSON.parse(responseText);
    } catch (_) {
      data = { rawResponse: responseText };
    }

    return res.status(response.status).json(data);
  } catch (error) {
    console.error("Vercel SMS Error:", error);
    return res.status(500).json({ error: error.message || 'Internal Server Error' });
  }
}
