const { ObjectId } = require("mongodb");
const QuestModel = require("../src/v1/models/quest.model");
const QuestGroupModel = require("../src/v1/models/questgroup.model");
const {
  publicBaseUrl,
  listGroupQuests,
  groupPriceLevel,
  isPaidGroup,
} = require("./mcu13Quest");

function playStoreUrl(questId) {
  const base =
    process.env.ANDROID_PLAY_STORE_URL ||
    "https://play.google.com/store/apps/details?id=com.usquaresolutions.mysticalcreatures";
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}referrer=${encodeURIComponent(`quest_id=${questId}`)}`;
}

function appStoreUrl() {
  return (
    process.env.IOS_APP_STORE_URL ||
    "https://apps.apple.com/app/id6717614238"
  );
}

function wantsGerman(req) {
  const header = String(req.headers["accept-language"] || "").toLowerCase();
  return header.startsWith("de");
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function loadQuestLandingData(id, de) {
  if (!ObjectId.isValid(id)) return null;
  const quest = await QuestModel.findOne({
    _id: new ObjectId(id),
    status: "active",
  }).populate("mythica_ID");
  if (!quest) return null;

  let title = quest.quest_title || "";
  let description = quest.description || "";
  let image = quest.quest_image || quest.mythica_ID?.creature_model || "";
  let priceLabel = de ? "Kostenlos" : "Free";
  let stations = 1;
  let kind = "quest";
  let kindLabel = de ? "Zauberort" : "Quest";

  if (quest.quest_group_id) {
    const group = await QuestGroupModel.findById(quest.quest_group_id);
    if (group && group.status === "active") {
      const groupQuests = await listGroupQuests(group._id);
      title = group.quest_group_name || title;
      description = group.description || description;
      image = group.image || image;
      stations = groupQuests.length;
      kind = "quest_group";
      kindLabel = de ? "Zauberort-Abenteuer" : "Magic place adventure";
      if (isPaidGroup(group)) {
        priceLabel = `€ ${groupPriceLevel(group)}`;
      }
    }
  }

  return {
    quest_id: String(quest._id),
    title,
    description,
    image,
    price_label: priceLabel,
    stations,
    kind,
    kind_label: kindLabel,
    play_store_url: playStoreUrl(quest._id),
    app_store_url: appStoreUrl(),
  };
}

async function questLandingJson(req, res) {
  const data = await loadQuestLandingData(req.params.id, wantsGerman(req));
  if (!data) {
    return res.status(404).json({ success: false, message: "Not found" });
  }
  return res.json({ success: true, data });
}

async function renderQuestLanding(req, res) {
  const de = wantsGerman(req);
  const data = await loadQuestLandingData(req.params.id, de);
  if (!data) {
    return res.status(404).send("Not found");
  }

  const title = data.title;
  const description = data.description;
  const image = data.image;
  const priceLabel = data.price_label;
  const stations = data.stations;
  const kindLabel = data.kind_label;
  const android = /android/i.test(req.headers["user-agent"] || "");
  const ios = /iphone|ipad|ipod/i.test(req.headers["user-agent"] || "");
  const storeHref = ios ? data.app_store_url : data.play_store_url;
  const storeLabel = de ? "App laden" : "Get the app";
  const stationsLabel = de ? "Stationen" : "Stations";

  const html = `<!DOCTYPE html>
<html lang="${de ? "de" : "en"}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin:0; font-family: Georgia, serif; background:#1b140c; color:#f6efe4; }
    .wrap { max-width: 720px; margin: 0 auto; padding: 24px; }
    img.hero { width:100%; max-height: 360px; object-fit: cover; border-radius: 16px; background:#2a2118; }
    h1 { font-size: 28px; margin: 20px 0 8px; }
    p { line-height: 1.5; color:#e6d8c4; }
    .meta { display:flex; gap:12px; flex-wrap:wrap; margin: 16px 0 24px; }
    .chip { background:#3a2c1c; padding:8px 12px; border-radius:999px; }
    a.btn { display:inline-block; background:#c9a15b; color:#1b140c; text-decoration:none; padding:14px 22px; border-radius:12px; font-weight:700; }
  </style>
</head>
<body>
  <div class="wrap">
    ${image ? `<img class="hero" src="${escapeHtml(image)}" alt="" />` : ""}
    <h1>${escapeHtml(title)}</h1>
    ${description ? `<p>${escapeHtml(description)}</p>` : ""}
    <div class="meta">
      <span class="chip">${escapeHtml(kindLabel)}</span>
      <span class="chip">${escapeHtml(priceLabel)}</span>
      <span class="chip">${stations} ${stationsLabel}</span>
    </div>
    <a class="btn" href="${escapeHtml(storeHref)}">${storeLabel}</a>
    ${
      !android && !ios
        ? `<p style="margin-top:16px"><a class="btn" href="${escapeHtml(
            appStoreUrl()
          )}">App Store</a></p>`
        : ""
    }
  </div>
</body>
</html>`;
  res.set("Content-Type", "text/html; charset=utf-8");
  return res.send(html);
}

function assetLinks(req, res) {
  const pkg =
    process.env.ANDROID_PACKAGE_NAME ||
    "com.usquaresolutions.mysticalcreatures";
  const fingerprints = String(
    process.env.ANDROID_SHA256 ||
      "92:F8:AE:E1:86:D5:20:A6:58:CA:9B:01:44:F6:A3:A8:C3:72:A8:A5:61:73:4D:CD:9D:D9:B0:75:F6:D4:15:89,5D:E8:30:29:74:5A:4D:D7:0E:E8:03:57:3D:48:8F:F6:84:01:9A:56:EC:27:A7:5F:10:40:53:AF:4C:32:06:F8"
  )
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  res.set("Content-Type", "application/json");
  return res.json([
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: {
        namespace: "android_app",
        package_name: pkg,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ]);
}

function appleAppSiteAssociation(req, res) {
  const team = process.env.APPLE_TEAM_ID || "AS6W66D5G6";
  const bundle =
    process.env.APPLE_BUNDLE_ID || "com.usquaresolutions.mysticalcreatures";
  res.set("Content-Type", "application/json");
  return res.json({
    applinks: {
      apps: [],
      details: [
        {
          appID: `${team}.${bundle}`,
          paths: ["/z/*"],
        },
      ],
    },
  });
}

module.exports = {
  renderQuestLanding,
  questLandingJson,
  assetLinks,
  appleAppSiteAssociation,
  publicBaseUrl,
};
