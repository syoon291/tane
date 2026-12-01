// Point tane at the owner's backend project: writes the project address and
// its publishable (public) key into account-config.js and adds the address to
// the Content Security Policy's connect-src in index.html, so the page may
// call that project and no other. Run from the repo root once the project
// exists (backend repo: docs/deployment.md), then commit both files.
//
//   node scripts/set-account.mjs https://<project-id>.supabase.co sb_publishable_...
//
// It refuses a secret key: only the publishable key may ever be in this repo.
import { readFileSync, writeFileSync } from "node:fs";
import { accountConfigProblem, CONNECT_BASE } from "./account-rules.mjs";

const [url, key] = process.argv.slice(2);
const problem = accountConfigProblem(url ?? "", key ?? "");
if (!url || !key || problem) {
  console.error(problem || "usage: node scripts/set-account.mjs https://<project-id>.supabase.co sb_publishable_...");
  process.exit(1);
}

const cfgPath = "account-config.js";
const cfg = readFileSync(cfgPath, "utf8");
const urlRe = /export const ACCOUNT_URL = "[^"]*";/, keyRe = /export const ACCOUNT_KEY = "[^"]*";/, cspRe = /connect-src [^;"]+/;
const html = readFileSync("index.html", "utf8");
// A pattern that no longer matches would silently change nothing: stop instead.
if (!urlRe.test(cfg) || !keyRe.test(cfg) || !cspRe.test(html)) {
  console.error("Nothing was changed: account-config.js or index.html no longer has the line this script edits (ACCOUNT_URL, ACCOUNT_KEY or the CSP connect-src). Update the script.");
  process.exit(1);
}
writeFileSync(cfgPath, cfg.replace(urlRe, `export const ACCOUNT_URL = ${JSON.stringify(url)};`).replace(keyRe, `export const ACCOUNT_KEY = ${JSON.stringify(key)};`));
writeFileSync("index.html", html.replace(cspRe, `connect-src ${CONNECT_BASE} ${url}`));
console.log(`tane now signs in to ${url}. Run npm run check, then commit account-config.js and index.html.`);
