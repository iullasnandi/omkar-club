
import fs from "node:fs";
import path from "node:path";

const SUPABASE_URL = process.env.SUPABASE_URL;

const SUPABASE_KEY =
  process.env.SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY;
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function getInitials(name) {
  return String(name || "M")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0])
    .join("")
    .toUpperCase() || "M";
}

function getPhotoURL(photoPath) {
  if (!photoPath) return "";

  if (/^https?:\/\//i.test(photoPath)) {
    return photoPath;
  }

  const encodedPath = String(photoPath)
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  return `${SUPABASE_URL}/storage/v1/render/image/public/profile-photos/${encodedPath}?width=260&height=260&resize=cover&quality=65`;
}

// Finds a div by ID and replaces its complete element,
// including any nested div elements.
function replaceDivById(html, elementId, replacement) {
  const escapedId = elementId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const openingRegex = new RegExp(
    `<div\\b(?=[^>]*\\bid=["']${escapedId}["'])[^>]*>`,
    "i"
  );

  const match = openingRegex.exec(html);

  if (!match) {
    throw new Error(`HTML element not found: ${elementId}`);
  }

  const start = match.index;
  const tokenRegex = /<\/?div\b[^>]*>/gi;

  tokenRegex.lastIndex = start;

  let depth = 0;
  let token;

  while ((token = tokenRegex.exec(html)) !== null) {
    if (/^<\/div/i.test(token[0])) {
      depth--;

      if (depth === 0) {
        return (
          html.slice(0, start) +
          replacement +
          html.slice(tokenRegex.lastIndex)
        );
      }
    } else {
      depth++;
    }
  }

  throw new Error(`Closing div not found: ${elementId}`);
}

function createMemberCard(member) {
  const name = escapeHTML(member.full_name || "Club Member");
  const post = escapeHTML(member.post || "Member");
  const phone = escapeHTML(member.mobile || "");

  const safePhone = String(member.mobile || "")
    .replace(/[^\d+*#]/g, "");

  const photo = getPhotoURL(member.profile_photo_path);

  const imageHTML = photo
    ? `<img
        class="member-photo loaded"
        src="${escapeHTML(photo)}"
        alt="${name} profile photo"
        width="122"
        height="122"
        loading="lazy"
        decoding="async"
      >`
    : "";

  return `
    <article class="member-card">
      <div class="member-card-top" aria-hidden="true"></div>

      <div class="photo-wrap">
        <div class="initials">${escapeHTML(getInitials(member.full_name))}</div>
        ${imageHTML}
      </div>

      <div class="member-info">
        <h3 class="member-name">${name}</h3>

        <div class="member-post">${post}</div>

        <div class="member-phone">
          <span>Phone: </span>
          ${
            phone
              ? `<a href="tel:${escapeHTML(safePhone)}">${phone}</a>`
              : "<span>Not provided</span>"
          }
        </div>
      </div>
    </article>
  `;
}

function createMobileMenuScript() {
  return `
    <script>
      const menuToggle = document.getElementById("menuToggle");
      const navLinks = document.getElementById("navLinks");

      menuToggle?.addEventListener("click", () => {
        const isOpen = navLinks?.classList.toggle("open") ?? false;

        menuToggle.setAttribute("aria-expanded", String(isOpen));
        menuToggle.setAttribute(
          "aria-label",
          isOpen ? "Close navigation menu" : "Open navigation menu"
        );

        menuToggle.textContent = isOpen ? "×" : "☰";
      });

      navLinks?.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", () => {
          navLinks.classList.remove("open");
          menuToggle?.setAttribute("aria-expanded", "false");

          if (menuToggle) {
            menuToggle.textContent = "☰";
          }
        });
      });
    </script>
  `;
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return res.status(405).send("Method not allowed.");
  }

  if (!SUPABASE_URL || !SUPABASE_KEY) {
  const diagnostics = {
    SUPABASE_URL: Boolean(process.env.SUPABASE_URL),
    SUPABASE_ANON_KEY: Boolean(process.env.SUPABASE_ANON_KEY),
    SUPABASE_PUBLISHABLE_KEY: Boolean(process.env.SUPABASE_PUBLISHABLE_KEY)
  };

  console.error("Supabase environment check:", diagnostics);

  return res.status(500).json({
    error: "Supabase configuration missing",
    variables: diagnostics
  });
}

  try {
    const filePath = path.join(process.cwd(), "members.html");

    let html = fs.readFileSync(filePath, "utf8");

    const apiURL =
      `${SUPABASE_URL}/rest/v1/member_profiles` +
      "?select=id,full_name,mobile,post,profile_photo_path,created_at" +
      "&status=eq.approved" +
      "&order=created_at.asc";

    const response = await fetch(apiURL, {
      method: "GET",
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${SUPABASE_KEY}`,
        Accept: "application/json"
      }
    });

    if (!response.ok) {
      console.error(
        "Supabase query failed:",
        response.status,
        await response.text()
      );

      throw new Error("Unable to retrieve approved members.");
    }

    const members = await response.json();

    const cards = members.map(createMemberCard).join("");

    const memberContent = cards || `
      <div class="message">
        <span class="message-symbol" aria-hidden="true">❋</span>
        No approved members are available to display yet.
      </div>
    `;

    // Replace the complete members grid.
    html = replaceDivById(
      html,
      "membersGrid",
      `<div class="members-grid" id="membersGrid" aria-live="polite">${memberContent}</div>`
    );

    // Update the member count.
    html = html.replace(
      /<span\b[^>]*\bid=["']memberCount["'][^>]*>[\s\S]*?<\/span>/i,
      `<span id="memberCount">${members.length} ${
        members.length === 1 ? "member" : "members"
      }</span>`
    );

    // Remove the old Supabase browser SDK script.
    html = html.replace(
      /<script\s+src=["']https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2["']\s*><\/script>/gi,
      ""
    );

    // Remove the old browser-side Supabase loader.
    html = html.replace(
      /<script>\s*const SUPABASE_URL[\s\S]*?<\/script>/i,
      createMobileMenuScript()
    );

    // Add structured data for search engines.
    const structuredData = {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: "Omkar Club",
      member: members.map(member => ({
        "@type": "Person",
        name: member.full_name,
        jobTitle: member.post || "Member",
        ...(member.mobile
          ? { telephone: member.mobile }
          : {})
      }))
    };

    const jsonLD = JSON.stringify(structuredData)
      .replace(/</g, "\\u003c");

    html = html.replace(
      /<\/head>/i,
      `<script type="application/ld+json">${jsonLD}</script>\n</head>`
    );

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");

    if (req.method === "HEAD") {
      return res.status(200).end();
    }

    return res.status(200).send(html);

  } catch (error) {
    console.error("Members page error:", error);

    return res
      .status(500)
      .send("Unable to load club members. Please try again later.");
  }
}
