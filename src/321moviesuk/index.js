// 321Movies UK for Nuvio — converted from the TJ-Plugins SkyStream plugin (plugin.skystream.js, embedded as-is).
import make from "./plugin.skystream.js";
import manifest from "./skystream.json";
import { makeProvider } from "../_lib/adapter.js";

var SITE = String(manifest.baseUrl || "https://321movies.pro").replace(/\/+$/, "");
function itemUrl(tm) { return SITE + "/" + (tm.type === "tv" ? "tv" : "movie") + "/" + tm.id; }

export const getStreams = makeProvider({
  id: "321moviesuk", name: "321Movies UK", make, manifest, mode: "tmdb",
  itemUrl: itemUrl,
  episodeUrl: function (tm, info) { return info.k === "s" ? SITE + "/tv/" + tm.id + "/" + info.S + "/" + info.E : itemUrl(tm); },
});
