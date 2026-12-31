// Regression tests for SuperLeo desktop UI polish & invariants:
// - In-flight Queen turns hydrate their user prompt bubble via TurnTraces/TurnTrace
// - No horizontal double-scrollbars in narrow cards/threads (.cv2-msgs, .wt-lines, .wc-lines, .cs-list, .hp-list)
// - .wl-detail > header button scoping never squishes nested .cv2-handoff-btn
// - Sidebar header has no search icon button
// - file:// links in assistant markdown are rewritten cleanly for AIRenderer

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

test("useChat hydrates running turns from TurnTraces and recovers missed user prompt", () => {
  const src = read("src/lib/useChat.ts");
  assert.match(src, /TurnTraces\(20\)/, "loadSession must query TurnTraces(20) for running turns");
  assert.match(src, /TurnTrace\(requestId\)/, "missed/in-flight turns must hydrate via TurnTrace(requestId)");
  assert.match(src, /r\.state === "running" && r\.session === id/, "must filter running turns for the active session");
});

test("DeskView sidebar header omits the search icon button", () => {
  const src = read("src/desk/DeskView.tsx");
  assert.doesNotMatch(src, /SearchIcon/, "SearchIcon should not be rendered in DeskView sidebar");
  assert.doesNotMatch(src, /setSideSearch/, "sideSearch toggle state should be removed");
});

test("narrow chat/card scrollers suppress horizontal scrollbars", () => {
  const convCss = read("src/views/conversations.css");
  assert.match(convCss, /\.cv2-msgs\s*\{[^}]*overflow-y:\s*auto;\s*overflow-x:\s*hidden;/);
  assert.match(convCss, /\.cv2-msgs\s*>\s*\*\s*\{[^}]*overflow-wrap:\s*anywhere;/);

  const worldCss = read("src/world/world.css");
  for (const sel of [".wi-text", ".wc-answer p", ".wt-thought pre", ".wt-lines", ".wc-lines", ".cs-list"]) {
    const escaped = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(
      worldCss,
      new RegExp(`${escaped}\\s*\\{[^}]*overflow-y:\\s*auto;\\s*overflow-x:\\s*hidden;`),
      `${sel} must use overflow-y: auto; overflow-x: hidden;`,
    );
  }

  const hpCss = read("src/components/handoff-panel.css");
  assert.match(hpCss, /\.hp-list\s*\{[^}]*overflow-y:\s*auto;\s*overflow-x:\s*hidden;/);
});

test("wl-detail header selectors are direct-child scoped so Hand off button keeps its width", () => {
  const worldCss = read("src/world/world.css");
  assert.doesNotMatch(worldCss, /\.wl-detail header button\b/, "descendant .wl-detail header button leaks into .cv2-phead");
  assert.match(worldCss, /\.wl-detail > header button\b/, "must scope to direct child .wl-detail > header button");

  const hpCss = read("src/components/handoff-panel.css");
  assert.match(hpCss, /\.cv2-handoff-btn\s*\{[^}]*white-space:\s*nowrap;/);
});

test("response markdown rewrites file:// links for safe clickable rendering", () => {
  const src = read("src/components/ai-elements/response.tsx");
  assert.match(src, /function rewriteFileLinks\(/);
  assert.match(src, /\/__file__\//);
});

test("developer power features are wired across DiffInspector, DecisionsCard, GitToolbar, RaceCompare, and CommandPalette", () => {
  const diffSrc = read("src/views/coding/DiffInspector.tsx");
  assert.match(diffSrc, /export function formatReviewBatch\(/);
  assert.match(diffSrc, /data-testid="diff-review-bar"/);

  const briefSrc = read("src/world/CommandBrief.tsx");
  assert.match(briefSrc, /handleInstantHandoff/);
  assert.match(briefSrc, /HandoffCodingSession/);

  const tbSrc = read("src/views/coding/GitToolbar.tsx");
  assert.match(tbSrc, /data-testid="coding-delivery-bar"/);
  assert.match(tbSrc, /CodingListeningPorts/);

  const raceSrc = read("src/views/coding/RaceCompare.tsx");
  assert.match(raceSrc, /CodingWorktreeMerge/);
  assert.match(raceSrc, /CodingWorktreeRemove/);

  const palSrc = read("src/views/coding/CommandPalette.tsx");
  assert.match(palSrc, /data-testid="palette-quick-dispatch"/);
  assert.match(palSrc, /StartCodingThread/);
});
