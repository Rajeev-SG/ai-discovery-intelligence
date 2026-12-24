// Decides whether a run failed and writes the one-line result that the journal
// and the summary both carry.
//
// A rejected page is a held result: the gates refused a proposal and the owner
// will see why. A failure is a fault in the run itself: the database, GitHub or
// Claude could not be used, the summary could not be posted, or every page that
// reached Claude was rejected, when more than one did (so the writer is not producing usable edits).
const shorten = (text, max) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

export function runOutcome(notes) {
  const failures = [...notes.failures];
  // One refused page on a quiet week is still just a held page.
  if (notes.attempts > 1 && notes.rejected === notes.attempts) {
    failures.push(`every attempted page was rejected (${notes.rejected} of ${notes.attempts})`);
  }
  const failed = failures.length > 0;
  const named = failures.map((line) => shorten(line, 160)).join("; ");
  const line = `adi-writer ${failed ? "FAILED" : "OK"}: ${notes.changed.length} changed, `
    + `${notes.held.length} held (${notes.rejected} rejected by the gates), `
    + `${failures.length} failed${failed ? `: ${named}` : "."}`;
  return { failed, failures, line: shorten(line, 1500) };
}
