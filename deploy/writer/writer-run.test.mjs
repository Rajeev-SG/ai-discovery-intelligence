// Whole runs of adi-writer.mjs with every outside effect faked. These cover what
// the unit tests cannot: which errors hold a page and which fail the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = (name) => fileURLToPath(new URL(name, import.meta.url));

function guide(extra = {}) {
  return {
    name: "Example", vendor: "Example Co", region: "Global", summary: "An old summary.",
    actions: ["One", "Two", "Three"].map((title) => ({ title, description: "Do it." })),
    mechanics: [
      "When it searches", "Where results come from", "Crawlers", "Keeping a page out",
      "Shopping", "Ads", "Measurement",
    ].map((label) => ({ label, undocumented: true })),
    changes: [{ date: "2026-01-01", change: "Something changed.", why: "It matters." }],
    // Long unchecked, so every surface is due a call.
    sources: [{ title: "Docs", url: "https://docs.example.com/a", checked: "2026-01-01" }],
    ...extra,
  };
}

function writerRun(t, { guides = { alpha: guide() }, state, ...scenario } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "adi-writer-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  // JSON is YAML, so a JSON parser stands in for the yaml package.
  write("tools/package.json", "{}");
  write("tools/node_modules/yaml/index.js",
    "exports.parseDocument = (text) => { let value; const errors = [];"
    + " try { value = JSON.parse(text); } catch (error) { errors.push(error); }"
    + " return { errors, warnings: [], toJS: () => value }; };");
  for (const [slug, value] of Object.entries(guides)) {
    write(`checkout/web/content/surfaces/${slug}.yaml`, JSON.stringify(value));
  }
  write("checkout/web/content/coming-soon.json", "{}");
  write("checkout/web/lib/generated-registry.json", '{"surfaces":[]}');
  write("checkout/docs/WRITER_BRIEF.md", "brief");
  write("checkout/docs/WRITER_REVIEW.md", "review");
  write("state/progress.json", JSON.stringify(state ?? { done: {}, pending: {}, declined: {}, attempted: {} }));
  write("calls", "");
  const result = spawnSync(process.execPath, ["--import", here("./writer-fakes.mjs"), here("./adi-writer.mjs")], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH, SCENARIO: JSON.stringify(scenario), CALLS: path.join(dir, "calls"),
      ADI_WRITER_CHECKOUT: path.join(dir, "checkout"), STATE_DIRECTORY: path.join(dir, "state"),
      ADI_WRITER_YAML: path.join(dir, "tools/package.json"),
      AI_DISCOVERY_DATABASE_URL: "postgres://u:p@127.0.0.1:1/db",
    },
  });
  const calls = fs.readFileSync(path.join(dir, "calls"), "utf8").split("\n").filter(Boolean).length;
  return { status: result.status, out: result.stdout + result.stderr, calls };
}

const two = { alpha: guide(), beta: guide() };

test("a good proposal opens a PR and the run succeeds", (t) => {
  const run = writerRun(t);
  assert.equal(run.status, 0, run.out);
  assert.match(run.out, /adi-writer OK: 1 changed/);
});

test("a refused proposal holds that page and the run succeeds", (t) => {
  for (const answer of ["unattributed", "unparseable"]) {
    const run = writerRun(t, { guides: two, answers: { alpha: answer } });
    assert.equal(run.status, 0, run.out);
    assert.match(run.out, /alpha — rejected by the gates/);
    assert.match(run.out, /adi-writer OK: 1 changed, 2 held \(1 rejected by the gates\), 0 failed/);
  }
});

test("a model that only returns unusable output fails the run", (t) => {
  const run = writerRun(t, { guides: two, answers: { alpha: "unparseable", beta: "unparseable" } });
  assert.equal(run.status, 1, run.out);
  assert.match(run.out, /every attempted page was rejected \(2 of 2\)/);
  // Listed under Failures in the summary body too, not only on the result line.
  assert.match(run.out, /^- every attempted page was rejected/m);
});

test("a source that answers with an error status holds the page", (t) => {
  const run = writerRun(t, { http: 404 });
  assert.equal(run.status, 0, run.out);
  assert.match(run.out, /rejected by the gates: source docs\.example\.com: source returned HTTP 404/);
});

const page = "https://docs.example.com/a";

test("a source that redirects to a different page holds the page and says where it went", (t) => {
  for (const redirects of [
    { [page]: "https://docs.example.com/retired" },
    { [page]: "https://other.example.com/a" },
    // Judged on the final address, not the first hop.
    { [page]: "https://docs.example.com/a/", "https://docs.example.com/a/": "https://docs.example.com/b" },
  ]) {
    const run = writerRun(t, { redirects });
    const final = Object.values(redirects).at(-1);
    assert.equal(run.status, 0, run.out);
    assert.match(run.out, /adi-writer OK: 0 changed, 1 held \(1 rejected by the gates\)/);
    assert.ok(run.out.includes(`${page} now redirects to a different page, ${final}`), run.out);
  }
});

test("a harmless redirect still passes the link check", (t) => {
  for (const target of ["https://docs.example.com/a/", "https://docs.example.com/en/a",
    "https://docs.example.com/en-GB/a/", "https://docs.example.com/a?hl=en"]) {
    const run = writerRun(t, { redirects: { [page]: target } });
    assert.equal(run.status, 0, run.out);
    assert.match(run.out, /adi-writer OK: 1 changed/, target);
  }
});

test("a network outage during the link check fails the run", (t) => {
  const run = writerRun(t, { curlExit: 7 });
  assert.equal(run.status, 1, run.out);
  assert.match(run.out, /adi-writer FAILED: .*source docs\.example\.com: curl failed/);
});

test("evidence too large to send fails the run", (t) => {
  const large = guide({ summary: "x".repeat(350), actions: Array(5).fill({ title: "T", description: "d".repeat(260) }) });
  large.sources = Array.from({ length: 12 }, (_, i) => (
    { title: "Docs", url: `https://docs.example.com/${i}/${"p".repeat(8000)}`, checked: "2026-01-01" }));
  const run = writerRun(t, { guides: { alpha: large } });
  assert.equal(run.status, 1, run.out);
  assert.match(run.out, /alpha — evidence exceeds bounded prompt size/);
});

test("a broken published guide fails the run without a model call", (t) => {
  const broken = guide({ sources: [{ title: "Docs", url: "http://docs.example.com/a", checked: "2026-01-01" }] });
  const run = writerRun(t, { guides: { alpha: broken } });
  assert.equal(run.status, 1, run.out);
  assert.equal(run.calls, 0);
  assert.match(run.out, /alpha — published guide fails the gates/);
});

test("the writer's own PR with failed checks fails the run", (t) => {
  const url = "https://github.com/Rajeev-SG/ai-discovery-intelligence/pull/1";
  const run = writerRun(t, { state: { done: {}, declined: {}, attempted: {}, pending: { alpha: { url } } } });
  assert.equal(run.status, 1, run.out);
  assert.match(run.out, /alpha — GitHub checks failed/);
});

test("a summary that cannot be posted fails the run and says so in the result line", (t) => {
  const run = writerRun(t, { summaryFails: true });
  assert.equal(run.status, 1, run.out);
  assert.match(run.out, /adi-writer FAILED: .*summary not posted/);
  assert.doesNotMatch(run.out, /adi-writer OK/);
});
