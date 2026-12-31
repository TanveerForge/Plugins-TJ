// NetMirror for Nuvio — converted from the TJ-Plugins SkyStream plugin (plugin.skystream.js, embedded as-is).
import make from "./plugin.skystream.js";
import manifest from "./skystream.json";
import { makeProvider } from "../_lib/adapter.js";

export const getStreams = makeProvider({
  id: "netmirror", name: "NetMirror", make, manifest, mode: "tmdb",
  itemUrl: function (tm) { return JSON.stringify({ mt: tm.type === "tv" ? "tv" : "movie", id: String(tm.id) }); },
  episodeUrl: function (tm, info) {
    return info.k === "s"
      ? JSON.stringify({ mt: "tv", id: String(tm.id), s: info.S, e: info.E, t: tm.title })
      : JSON.stringify({ mt: "movie", id: String(tm.id), t: tm.title });
  },
});
