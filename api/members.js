
import fs from "node:fs";
import path from "node:path";

export default async function handler(req, res) {
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).send("Supabase configuration missing.");
  }

  try {
    const filePath = path.join(process.cwd(), "members.html");
    let html = fs.readFileSync(filePath, "utf8");

    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/member_profiles?select=id,full_name,mobile,post,profile_photo_path,created_at&status=eq.approved&order=created_at.asc`,
      {
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${SUPABASE_KEY}`
        }
      }
    );

    if (!response.ok) {
      throw new Error("Supabase member query failed.");
    }

    const members = await response.json();

    const esc = (value) =>
      String(value ?? "").replace(/[&<>"']/g, (char) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
      }[char]));

    const initials = (name) =>
      String(name || "M")
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part[0])
        .join("")
        .toUpperCase() || "M";

    function photoURL(photoPath) {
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

    const cards = members.map(member => {
      const name = esc(member.full_name || "Club Member");
      const post = esc(member.post || "Member");
      const phone = esc(member.mobile || "");
      const safePhone = String(member.mobile || "").replace(/[^\d+*#]/g, "");
      const photo = photoURL(member.profile_photo_path);

      const imageHTML = photo
        ? `<img class="member-photo loaded"
             src="${esc(photo)}"
             alt="${name} profile photo"
             width="122" height="122"
             loading="lazy" decoding="async">`
        : "";

      return `
        <article class="member-card">
          <div class="member-card-top" aria-hidden="true"></div>
          <div class="photo-wrap">
            <div class="initials">${esc(initials(member.full_name))}</div>
            ${imageHTML}
          </div>
          <div class="member-info">
            <h3 class="member-name">${name}</h3>
            <div class="member-post">${post}</div>
            <div class="member-phone">
              <span>Phone: </span>
              ${
                phone
                  ? `<a href="tel:${esc(safePhone)}">${phone}</a>`
                  : "<span>Not provided</span>"
              }
            </div>
          </div>
        </article>
      `;
    }).join("");

    const memberContent = cards ||
      `<div class="message">
        <span class="message-symbol" aria-hidden="true">❋</span>
        No approved members are available to display yet.
      </div>`;

    html = html.replace(
      /<div class="members-grid" id="membersGrid"[^>]*>[\s\S]*?<\/div>\s*(?=<\/div>\s*<\/div>)/,
      `<div class="members-grid" id="membersGrid">${memberContent}</div>`
    );

    html = html.replace(
      /<span id="memberCount">[\s\S]*?<\/span>/,
      `<span id="memberCount">${members.length} ${members.length === 1 ? "member" : "members"}</span>`
    );

    // Remove the old browser-side Supabase loader.
    html = html.replace(
      /<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@2"><\/script>/,
      ""
    );

    html = html.replace(
      /<script>\s*const SUPABASE_URL[\s\S]*?<\/script>/,
      `<script>
        const menuToggle = document.getElementById("menuToggle");
        const navLinks = document.getElementById("navLinks");

        menuToggle?.addEventListener("click", () => {
          const isOpen = navLinks.classList.toggle("open");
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
            menuToggle.setAttribute("aria-expanded", "false");
            menuToggle.textContent = "☰";
          });
        });
      </script>`
    );

    const structuredData = {
      "@context": "https://schema.org",
      "@type": "Organization",
      "name": "Omkar Club",
      "member": members.map(member => ({
        "@type": "Person",
        "name": member.full_name,
        "jobTitle": member.post || "Member",
        "telephone": member.mobile || undefined
      }))
    };

    const jsonLD = JSON.stringify(structuredData)
      .replace(/</g, "\\u003c");

    html = html.replace(
      "</head>",
      `<script type="application/ld+json">${jsonLD}</script>\n</head>`
    );

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");

    return res.status(200).send(html);

  } catch (error) {
    console.error("Members page error:", error);
    return res.status(500).send("Unable to load club members.");
  }
}
