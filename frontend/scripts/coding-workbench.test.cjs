const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
function loadTS(rel) {
  const full = path.resolve(root, rel);
  const src = fs.readFileSync(full, 'utf8');
  const compiled = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(compiled, { module: mod, exports: mod.exports, Date, Map, Set, Math }, { filename: full });
  return mod.exports;
}

const types = loadTS('src/views/coding/types.ts');

test('parseUnifiedDiff parses modified, added, and hunk line numbers accurately', () => {
  const raw = [
    'diff --git a/src/app.go b/src/app.go',
    'index 111..222 100644',
    '--- a/src/app.go',
    '+++ b/src/app.go',
    '@@ -10,3 +10,4 @@ func run() {',
    ' lineA',
    '-oldLine',
    '+newLine1',
    '+newLine2',
    ' lineB',
    'diff --git a/new.ts b/new.ts',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/new.ts',
    '@@ -0,0 +1,2 @@',
    '+export const x = 1;',
    '+export const y = 2;',
  ].join('\n');

  const files = types.parseUnifiedDiff(raw);
  assert.equal(files.length, 2);
  assert.equal(files[0].path, 'src/app.go');
  assert.equal(files[0].add, 2);
  assert.equal(files[0].del, 1);
  assert.equal(files[1].path, 'new.ts');
  assert.equal(files[1].isNew, true);
  assert.equal(files[1].add, 2);

  const split = types.buildSplitRows(files[0].lines);
  assert.equal(split[0].kind, 'hunk');
  assert.equal(split[1].kind, 'pair');
  assert.equal(split[1].left.oldLine, 10);
  assert.equal(split[1].right.newLine, 10);
  // Deletion paired side-by-side with first addition, second addition paired with empty left.
  assert.equal(split[2].left.text, 'oldLine');
  assert.equal(split[2].right.text, 'newLine1');
  assert.equal(split[3].left, undefined);
  assert.equal(split[3].right.text, 'newLine2');
});

test('groupThreads groups worktree runs under repoRoot and hides queen runs', () => {
  const parse = (s) => (s ? new Date(s) : null);
  const runs = [
    { id: 'r1', thread: 't1', agent: 'codex', prompt: 'Add feature', cwd: '/tmp/wt/repo-1', repoRoot: '/repos/demo', worktree: true, branch: 'sl/add-feat', state: 'done', started: '2026-12-30T10:00:00Z' },
    { id: 'r2', thread: 't1', agent: 'agy', prompt: 'Handoff\n\nNew instruction:\nFinish tests', cwd: '/tmp/wt/repo-1', repoRoot: '/repos/demo', worktree: true, branch: 'sl/add-feat', state: 'running', started: '2026-12-30T10:05:00Z' },
    { id: 'q1', thread: 'tq', agent: 'grok', prompt: 'Queen internal', cwd: '/ws', queen: true, state: 'done', started: '2026-12-30T10:06:00Z' },
  ];
  const threads = types.groupThreads(runs, parse);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].projectKey, '/repos/demo');
  assert.equal(threads[0].agent, 'agy');
  assert.equal(threads[0].runs.length, 2);
  assert.equal(types.threadTitle(runs[1].prompt), 'Finish tests');
});
