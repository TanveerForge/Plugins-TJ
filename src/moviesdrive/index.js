// MoviesDrive for Nuvio — native provider written for TJ-Plugins.
// Flow: TMDB (imdb/title) -> site search.php (JSON hits) -> WP post ->
// mdrive.lol/archive pages -> hubcloud.mov/drive links -> hubcloud.php ->
// workers.dev / TBOX / r2 file links (resolver adapted from our KatMovieHD plugin).
const TMDB_API_KEY = "439c478a771f35c05022f9feabcca01c";
const SITES = ["https://new8.moviesdrive.cyou", "https://moviesdrive.cloud", "https://moviesdrives.mov"];
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function getText(url, headers) {
  return fetch(url, { headers: Object.assign({
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.5", "Connection": "keep-alive"
  }, headers || {}) }).then(function (r) {
    return r.text().then(function (t) { return { status: r.status, text: t }; });
  });
}
function qualityOf(text) {
  const m = String(text || "").match(/(2160p|1440p|1080p|720p|480p|360p|4k)/i);
  return m ? m[1].toLowerCase() : "Unknown";
}
function clean(s) { return String(s || "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#8211;|&ndash;/g, "-").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(); }
function encUrl(u) {
  return encodeURI(String(u)).replace(/[\[\]]/g, function (c) { return c === "[" ? "%5B" : "%5D"; });
}

// Direct file links on a hubcloud.php page: workers.dev "Download File",
// r2 / pixel / pixeldrain (older layouts).
function phpFileLinks(html) {
  const out = [];
  function push(u) {
    if (u && out.indexOf(u) < 0) out.push(encUrl(u.replace(/&amp;/g, "&")));
  }
  let m;
  const hw = /href="(https:\/\/[^"]*\.workers\.dev\/[^"]+)"/gi;
  while ((m = hw.exec(html))) push(m[1]);
  const r2 = (html.match(/https:\/\/[^"'\s<>]*r2\.cloudflarestorage\.com[^"'\s<>]+/) || [])[0];
  if (r2) push(r2);
  const px = (html.match(/https:\/\/pixel\.hubcloud\.[a-z]+\/\?id=[^"'\s<>]+/) || [])[0];
  if (px) push(px);
  if (!out.length) {
    const pd = (html.match(/https:\/\/pixeldrain\.(?:com|dev)\/u\/[A-Za-z0-9]+/) || [])[0];
    if (pd) push("https://pixeldrain.com/api/file/" + pd.split("/u/")[1] + "?download");
  }
  return out;
}

// HubCloud: drive page -> a#download (hubcloud.php) -> file links; also
// follows the TBOX (/drive/zd/) link whose page embeds the file URL as JSON.
function resolveHubcloud(pageUrl) {
  const out = [];
  if (!/^https?:\/\//i.test(String(pageUrl || ""))) return Promise.resolve(out);
  return getText(pageUrl, { Referer: "https://hubcloud.mov/" }).then(function (res) {
    const html = res.text || "";
    let dl = (html.match(/id=["']download["'][^>]*href=["']([^"']+)["']/) || html.match(/href=["']([^"']*hubcloud\.php[^"']+)["']/) || [])[1];
    if (!dl) return out;
    dl = dl.replace(/&amp;/g, "&");
    if (/hubcloud\.php|gamerxyt/.test(dl)) {
      return getText(dl, { Referer: pageUrl }).then(function (res2) {
        const d2 = res2.text || "";
        phpFileLinks(d2).forEach(function (u) { out.push({ url: u, referer: dl }); });
        const tbox = (d2.match(/href="(https:\/\/hubcloud\.[a-z]+\/drive\/zd\/[^"]+)"/) || [])[1];
        if (tbox && out.length < 3) {
          return getText(tbox.replace(/&amp;/g, "&"), { Referer: dl }).then(function (res3) {
            const d3 = (res3.text || "").replace(/\\\//g, "/");
            const link = (d3.match(/"link"\s*:\s*"(https:[^"]+)"/) || [])[1];
            if (link) out.push({ url: encUrl(link), referer: tbox });
            phpFileLinks(d3).forEach(function (u) { out.push({ url: u, referer: tbox }); });
            return out;
          }).catch(function () { return out; });
        }
        return out;
      });
    }
    if (/r2\.cloudflarestorage\.com|pixel\.hubcloud|pixeldrain|workers\.dev/.test(dl)) out.push({ url: encUrl(dl), referer: pageUrl });
    return out;
  }).catch(function () { return out; });
}

function fetchSearch(site, q) {
  return getText(site + "/search.php?q=" + encodeURIComponent(q) + "&page=1").then(function (res) {
    try {
      const j = JSON.parse(res.text || "{}");
      return (j.hits || []).map(function (h) { return h.document || {}; }).filter(function (d) { return d.permalink; });
    } catch (e) { return []; }
  }).catch(function () { return []; });
}

function pickPost(hits, title, year, imdb, isTv) {
  const t = String(title || "").toLowerCase();
  function score(d) {
    let s = 0;
    if (imdb && d.imdb_id === imdb) s += 100;
    const pt = String(d.post_title || "").toLowerCase();
    if (pt.indexOf(t) >= 0) s += 40;
    if (year && pt.indexOf(String(year)) >= 0) s += 10;
    if (isTv && /season/.test(pt)) s += 15;
    if (!isTv && /full movie/.test(pt)) s += 5;
    return s;
  }
  let best = null, bs = -1;
  hits.forEach(function (d) { const s = score(d); if (s > bs) { bs = s; best = d; } });
  return bs >= 40 ? best : null;
}

// Archive links on a post page, grouped by the preceding "Season N" heading for TV.
function postArchives(html) {
  const events = [];
  let m;
  const seasonRe = /Season\s*(\d+)/gi;
  while ((m = seasonRe.exec(html))) events.push({ pos: m.index, season: parseInt(m[1], 10) });
  const archRe = /href="(https:\/\/mdrive\.lol\/archive\/\d+\/)"[^>]*>([^<]{0,60})</gi;
  const archs = [];
  while ((m = archRe.exec(html))) archs.push({ pos: m.index, url: m[1], label: clean(m[2]) });
  archs.forEach(function (a) {
    let season = null;
    events.forEach(function (e) { if (e.pos < a.pos) season = e.season; });
    a.season = season;
    a.quality = qualityOf(a.label);
  });
  return archs;
}

// HubCloud drive links on an archive page; for episode archives also capture
// the nearest preceding "EpNN" label for each link.
function archiveDriveLinks(html) {
  const eps = [];
  let m;
  const epRe = /Ep\s*(\d+)/gi;
  while ((m = epRe.exec(html))) eps.push({ pos: m.index, ep: parseInt(m[1], 10) });
  const out = [];
  const seen = {};
  const re = /href="(https:\/\/hubcloud\.[a-z]+\/(?:drive\/)?[^"]+)"/gi;
  while ((m = re.exec(html))) {
    const url = m[1].replace(/&amp;/g, "&");
    if (seen[url]) continue;
    seen[url] = 1;
    let ep = null;
    for (let i = 0; i < eps.length; i++) {
      if (eps[i].pos < m.index && m.index - eps[i].pos < 600) ep = eps[i].ep;
    }
    out.push({ ep: ep, url: url });
  }
  return out;
}

async function getStreams(tmdbId, mediaType, seasonNum, episodeNum) {
  try {
    const type = mediaType === "tv" ? "tv" : "movie";
    const season = parseInt(seasonNum, 10) || 1;
    const episode = parseInt(episodeNum, 10) || 1;
    const tm = await getText("https://api.themoviedb.org/3/" + type + "/" + tmdbId + "?api_key=" + TMDB_API_KEY)
      .then(function (r) { return JSON.parse(r.text); });
    const title = tm.title || tm.name || "";
    const year = String(tm.release_date || tm.first_air_date || "").slice(0, 4);
    const imdb = (tm.external_ids && tm.external_ids.imdb_id) || tm.imdb_id || "";

    let post = null, site = SITES[0];
    const queries = [];
    if (imdb) queries.push(imdb);
    if (title) queries.push(year ? title + " " + year : title);
    if (title) queries.push(title);
    for (let si = 0; si < SITES.length && !post; si++) {
      for (let qi = 0; qi < queries.length && !post; qi++) {
        const hits = await fetchSearch(SITES[si], queries[qi]);
        const picked = pickPost(hits, title, year, imdb, type === "tv");
        if (picked) { post = picked; site = SITES[si]; }
      }
    }
    if (!post) return [];
    const permalink = post.permalink.startsWith("http") ? post.permalink : site + post.permalink;
    const postRes = await getText(permalink);
    if (postRes.status !== 200) return [];
    const archs = postArchives(postRes.text || "");
    if (!archs.length) return [];

    const results = [];
    const seen = {};
    function addStreams(urls, quality, label) {
      urls.forEach(function (it) {
        const u = typeof it === "string" ? it : it.url;
        if (!u || seen[u]) return; seen[u] = 1;
        const headers = { "User-Agent": UA, "Cookie": "xyt=1" };
        if (it && typeof it === "object" && it.referer) headers.Referer = it.referer;
        results.push({
          name: "MoviesDrive", title: "MoviesDrive " + (label || quality),
          url: u, quality: quality, headers: headers, provider: "moviesdrive",
        });
      });
    }
    function archiveQuality(html, fallback) {
      const t = (String(html || "").match(/<title>([^<]+)<\/title>/i) || [])[1] || "";
      const d = clean(t);
      const q = qualityOf(d);
      return q !== "Unknown" ? q : fallback;
    }

    if (type === "movie") {
      const list = archs.filter(function (a) { return !/zip/i.test(a.label); }).slice(0, 6);
      for (const a of list) {
        const ar = await getText(a.url).catch(function () { return { text: "" }; });
        const drives = archiveDriveLinks(ar.text || "");
        const q = archiveQuality(ar.text, a.quality);
        for (const d of drives.slice(0, 2)) {
          const urls = await resolveHubcloud(d.url);
          addStreams(urls, q, a.label || q);
        }
      }
    } else {
      const seasonArchs = archs.filter(function (a) { return a.season === season && !/zip/i.test(a.label); });
      const list = (seasonArchs.length ? seasonArchs : archs.filter(function (a) { return !/zip/i.test(a.label); })).slice(0, 3);
      for (const a of list) {
        const ar = await getText(a.url).catch(function () { return { text: "" }; });
        const drives = archiveDriveLinks(ar.text || "");
        let target = drives.filter(function (d) { return d.ep === episode; })[0];
        if (!target && drives.length >= episode) target = drives[episode - 1];
        if (!target) continue;
        const urls = await resolveHubcloud(target.url);
        addStreams(urls, archiveQuality(ar.text, a.quality), a.label + " E" + episode);
      }
    }
    const rank = { "2160p": 0, "4k": 0, "1440p": 1, "1080p": 2, "720p": 3, "480p": 4, "360p": 5 };
    results.sort(function (x, y) { return (rank[x.quality] != null ? rank[x.quality] : 9) - (rank[y.quality] != null ? rank[y.quality] : 9); });
    return results;
  } catch (e) {
    return [];
  }
}

export { getStreams };
