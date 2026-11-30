// The player dock (wave 6): the ambiance that keeps going while you read.
// One Spotify embed in #player, outside <main id="view">, so it survives
// every render and hash change; playing something else replaces its src.
// Nothing loads from Spotify until the owner taps Play (the iframe is only
// made then), and closing removes it, so the music stops and nothing stays
// connected. The CSP allows frames from https://open.spotify.com only.
import { $, announce } from "./ui.js";
import { embedUrl } from "./music.js";

let frame = null;

export function initPlayer() {
  $("#player-close").addEventListener("click", () => closePlayer(true));
}

// ref: { kind, spotifyId }; label: "Ambiance · <name>" or "Song · <name>".
export function play(ref, label) {
  const src = embedUrl(ref);
  if (!src) return false;
  const dock = $("#player");
  dock.hidden = false;
  document.body.classList.add("has-player");
  if (!frame) {
    frame = document.createElement("iframe");
    frame.height = "80";
    frame.width = "100%";
    frame.setAttribute("allow", "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture");
    frame.setAttribute("loading", "lazy");
    frame.setAttribute("frameborder", "0");
    frame.className = "player-frame";
    $("#player-slot").append(frame);
  }
  frame.title = `Spotify player: ${label}`;
  if (frame.getAttribute("src") !== src) frame.setAttribute("src", src);
  $("#player-label").textContent = label;
  announce(`${label} is in the player above the tabs. If it does not start, tap play in it.`);
  return true;
}

export function closePlayer(byButton = false) {
  frame?.remove();
  frame = null;
  $("#player").hidden = true;
  document.body.classList.remove("has-player");
  if (byButton) {
    announce("Player closed.");
    $("#view").focus({ preventScroll: true });
  }
}
