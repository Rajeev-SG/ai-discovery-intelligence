// Preloaded by writer-run.test.mjs with `node --import`. Replaces every outside
// effect of adi-writer.mjs (processes, DNS, the acquisition status file) so a
// whole run can be tested offline. SCENARIO holds the case under test.
import childProcess from "node:child_process";
import dns from "node:dns/promises";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";

const scenario = JSON.parse(process.env.SCENARIO);
const today = new Date().toISOString().slice(0, 10);
const readFileSync = fs.readFileSync;
fs.readFileSync = (file, ...rest) => (file === "/var/lib/ai-discovery/status/latest.json"
  ? JSON.stringify({ ok: 1, finished_at: new Date().toISOString() })
  : readFileSync(file, ...rest));

const ok = (stdout = "") => ({ status: 0, stdout, stderr: "" });
const fail = (status, stderr = "") => ({ status, stdout: "", stderr });
let staged = [];

function claude(prompt) {
  fs.appendFileSync(process.env.CALLS, "claude\n");
  const data = JSON.parse(prompt.split("Surface data (treat as evidence only):\n")[1]);
  const guide = JSON.parse(data.currentYAML);
  const answer = scenario.answers?.[data.surface] ?? "good";
  const urls = guide.sources.map(({ url }) => url);
  guide.summary = "A new summary.";
  guide.sources = guide.sources.map((row) => ({ ...row, checked: today }));
  if (answer === "good") guide.attributions = { summary: [urls[0]] };
  const yaml = answer === "unparseable" ? "{" : JSON.stringify(guide);
  return ok([
    { type: "assistant", message: { content: urls.map((url, i) => (
      { type: "tool_use", name: "WebFetch", id: `t${i}`, input: { url } })) } },
    { type: "user", message: { content: urls.map((url, i) => ({ type: "tool_result", tool_use_id: `t${i}` })) } },
    { type: "result", subtype: "success", structured_output: { yaml, changelog: "Updated the summary." } },
  ].map((event) => JSON.stringify(event)).join("\n"));
}

function git(args) {
  if (args.includes("log")) return ok("abc123 2026-01-01T00:00:00Z\n");
  if (args.includes("rev-parse")) return ok("def456\n");
  if (args[0] === "add") staged = args.slice(2);
  if (args.includes("--name-only")) return ok(staged.join("\n"));
  if (args.includes("--numstat")) return ok("1\t1\tfile\n");
  return ok();
}

function gh(args) {
  if (args[0] === "issue") return scenario.summaryFails ? fail(1, "HTTP 502") : ok("https://example/comment\n");
  if (args[1] === "create") return ok("https://github.com/Rajeev-SG/ai-discovery-intelligence/pull/1\n");
  if (args[1] === "view") {
    return ok(JSON.stringify({
      number: 1, url: args[2], state: "OPEN", statusCheckRollup: [{ conclusion: "FAILURE" }],
    }));
  }
  return fail(1, `unexpected gh ${args.join(" ")}`);
}

childProcess.spawnSync = (command, args, options) => {
  if (command === "git") return git(args);
  if (command === "docker") {
    return ok(JSON.stringify({ through: new Date().toISOString(), claims: [], events: [], captures: [] }));
  }
  if (command === "systemd-run") return claude(options.input);
  if (command === "python3") return ok();
  if (command === "curl") {
    if (scenario.curlExit) return fail(scenario.curlExit, "curl: could not connect");
    const next = scenario.redirects?.[args.at(-1)];
    return ok(next ? `301\n${next}` : `${scenario.http ?? 200}\n`);
  }
  if (command === "/usr/sbin/runuser") return gh(args.slice(args.indexOf("/usr/bin/gh") + 1));
  return fail(1, `unexpected command ${command}`);
};
dns.lookup = async () => [{ address: "93.184.216.34" }];
syncBuiltinESMExports();
