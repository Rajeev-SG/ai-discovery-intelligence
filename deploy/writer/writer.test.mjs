// Offline tests for the weekly writer. No model, no network, no database.
// Run from the repo root with:  make review
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { orderSurfaces } from "./writer-changes.mjs";
import { PageRejected, sourceUrl, validateGuide } from "./writer-gates.mjs";
import { runOutcome } from "./writer-outcome.mjs";

const today = "2026-12-20";
const labels = [
  "When it searches", "Where results come from", "Crawlers", "Keeping a page out",
  "Shopping", "Ads", "Measurement",
];

function guideFixture() {
  return {
    name: "Example Assistant",
    vendor: "Example Co",
    region: "Global",
    summary: "Example Assistant answers questions and cites some pages.",
    actions: [
      { title: "Check the setting", description: "Review the public crawler setting." },
      { title: "Measure referrals", description: "Use the referral report." },
      { title: "Watch the feed", description: "Check the product feed." },
    ],
    mechanics: labels.map((label, i) => (i === 2
      ? { label, crawlers: [{ userAgent: "ExampleBot", purpose: "Indexes pages", blocked: "Blocked by robots.txt" }] }
      : { label, description: `Describes ${label.toLowerCase()}.` })),
    changes: [{ date: "2026-11-27", change: "The public crawler list changed.", why: "Buyers can check which pages it reads." }],
    sources: [
      { title: "Crawler documentation", url: "https://docs.example.com/crawlers", checked: "2026-12-01" },
      { title: "Release notes", url: "https://docs.example.com/release-notes", checked: "2026-12-01" },
    ],
  };
}

// A new change is prepended, so the old change moves from index 0 to index 1.
// Both sources were fetched today, as the writer's brief requires.
function prependedChange() {
  const previous = guideFixture();
  const [crawlers, releaseNotes] = previous.sources.map(({ url }) => url);
  const next = structuredClone(previous);
  next.sources = next.sources.map((row) => ({ ...row, checked: today }));
  next.changes = [
    { date: "2026-12-18", change: "A new crawler was listed.", why: "Buyers can check it." },
    previous.changes[0],
  ];
  const allowed = new Set(previous.sources.map(({ url }) => url));
  const verified = new Set(allowed);
  const attributions = {
    "changes.0.change": [releaseNotes],
    "changes.0.why": [releaseNotes],
    "changes.1.date": [crawlers],
    "changes.1.change": [crawlers],
    "changes.1.why": [crawlers],
  };
  return { previous, next, allowed, verified, attributions, releaseNotes };
}

test("an unchanged guide passes the gate", () => {
  const previous = guideFixture();
  const allowed = new Set(previous.sources.map(({ url }) => url));
  assert.doesNotThrow(() => validateGuide(structuredClone(previous), previous, new Set(), allowed, new Set(), today));
});

// Reproduction of the weekly failure. The brief asked for attribution of the
// change text and reason, but never named changes.N.date, so the gate rejects.
test("a prepended change without date attribution is rejected at changes.0.date", () => {
  const { previous, next, allowed, verified, attributions } = prependedChange();
  next.attributions = attributions;
  assert.throws(
    () => validateGuide(next, previous, verified, allowed, new Set(), today),
    (error) => error instanceof PageRejected && /changes\.0\.date/.test(error.message),
  );
});

test("the same prepended change passes once its dates are attributed too", () => {
  const { previous, next, allowed, verified, attributions, releaseNotes } = prependedChange();
  next.attributions = { ...attributions, "changes.0.date": [releaseNotes] };
  assert.doesNotThrow(() => validateGuide(next, previous, verified, allowed, new Set(), today));
});

test("the brief asks for attribution of every change date", () => {
  const brief = fs.readFileSync(new URL("../../docs/WRITER_BRIEF.md", import.meta.url), "utf8");
  assert.match(brief, /changes\.N\.date/);
});

test("a due source that was not re-fetched today is rejected as a page, not a fault", () => {
  const previous = guideFixture();
  const next = structuredClone(previous);
  next.summary = "A changed summary.";
  next.attributions = { summary: [previous.sources[0].url] };
  const allowed = new Set(previous.sources.map(({ url }) => url));
  assert.throws(
    () => validateGuide(next, previous, new Set(), allowed, new Set([previous.sources[0].url]), today),
    (error) => error instanceof PageRejected && /due source was not re-fetched/.test(error.message),
  );
});

test("a malformed source URL is a rejection of the proposal", () => {
  assert.throws(() => sourceUrl("not a url"), PageRejected);
  assert.throws(() => sourceUrl("http://example.com/x"), PageRejected);
});

// The call cap defers pages. These tests show a deferred page is not starved:
// it keeps its older stamp, so it sorts first on the next run.
test("deferred surfaces go first on the next run", () => {
  // a and b got calls last run and were stamped; c and d were deferred and never stamped.
  const attempted = { a: 500, b: 510 };
  assert.deepEqual(orderSurfaces(["a", "b", "c", "d"], attempted), ["c", "d", "a", "b"]);
});

test("with a cap below the surface count, every surface is called within ceil(N/cap) runs", () => {
  const slugs = Array.from({ length: 30 }, (_, i) => `surface-${String(i).padStart(2, "0")}`);
  const cap = 12;
  const attempted = {};
  const firstCalled = new Map();
  for (let run = 1; run <= 3; run += 1) {
    for (const slug of orderSurfaces(slugs, attempted).slice(0, cap)) {
      attempted[slug] = run * 1000; // only a surface that gets a call is stamped
      if (!firstCalled.has(slug)) firstCalled.set(slug, run);
    }
  }
  assert.equal(firstCalled.size, slugs.length, "some surface was never called");
  assert.equal(Math.max(...firstCalled.values()), Math.ceil(slugs.length / cap));
});

test("one attempted page rejected out of two is not a fault", () => {
  const outcome = runOutcome({
    attempts: 2, rejected: 1, changed: ["a — proposed"], held: ["b — rejected by the gates: x."], failures: [],
  });
  assert.equal(outcome.failed, false);
  assert.match(outcome.line, /^adi-writer OK: 1 changed, 1 held \(1 rejected by the gates\), 0 failed\.$/);
});

test("the only attempted page being rejected is not a fault", () => {
  const outcome = runOutcome({ attempts: 1, rejected: 1, changed: [], held: ["a — rejected"], failures: [] });
  assert.equal(outcome.failed, false);
});

test("every attempted page rejected is a fault and the result line names it", () => {
  const outcome = runOutcome({
    attempts: 2, rejected: 2, changed: [], held: ["a — rejected", "b — rejected"], failures: [],
  });
  assert.equal(outcome.failed, true);
  assert.match(outcome.line, /every attempted page was rejected \(2 of 2\)/);
});

test("a real fault fails the run and names each failure in the result line", () => {
  const outcome = runOutcome({
    attempts: 1, rejected: 0, changed: [], held: [],
    failures: ["amazon-rufus — Claude did not complete (error result)", "could not reach the database"],
  });
  assert.equal(outcome.failed, true);
  assert.match(outcome.line, /^adi-writer FAILED: 0 changed, 0 held \(0 rejected by the gates\), 2 failed: /);
  assert.match(outcome.line, /amazon-rufus — Claude did not complete/);
  assert.match(outcome.line, /could not reach the database/);
});

test("a run with nothing to do succeeds", () => {
  const outcome = runOutcome({ attempts: 0, rejected: 0, changed: [], held: [], failures: [] });
  assert.equal(outcome.failed, false);
});
