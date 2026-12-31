// CEO Command Brief & 3D pill telemetry checks: verifies decisions prioritization,
// live work ordering across local/remote agents, and specific project+tool pill labels.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadTS(relPath, mocks = {}) {
  const src = fs.readFileSync(path.resolve(__dirname, relPath), 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  const fakeReq = (spec) => {
    if (spec in mocks) return mocks[spec];
    return {};
  };
  new Function('module', 'exports', 'require', out)(mod, mod.exports, fakeReq);
  return mod.exports;
}

const i18nMock = { translate: (k) => k };
const clusterData = loadTS('../src/world/clusterData.ts', {
  '../lib/i18n': i18nMock,
  '../lib/queenName': { getQueenName: () => ({ name: 'queen' }) },
  '../lib/format': { engineLabel: (e) => e, queenEngineNote: () => '' },
});

const fleetMod = loadTS('../src/world/fleetTelemetry.ts', {
  '../canvas/data': { isToday: () => true },
  './clusterData': clusterData,
  './hosts': {
    cliName: (a) => a.name.split('.')[0],
    isCore: (a) => a.name === 'core' && a.kind === 'superleo',
    isStandby: (a) => a.state === 'standby' || a.state === 'standby-unready',
  },
});

test('termState surfaces exact project and tool instead of generic session count', () => {
  const work = clusterData.termState({
    working: 1,
    waiting: 0,
    idle: 0,
    at: '',
    sessions: [{ id: 's1', project: 'superleo', state: 'working', tool: 'run_command', tools: 4, since: '', started: '', last: '' }],
  });
  assert.equal(work.status, 'superleo · run_command');

  const perm = clusterData.termState({
    working: 0,
    waiting: 1,
    idle: 0,
    at: '',
    sessions: [{ id: 's2', project: 'qi', state: 'waiting', wait: 'permission', tool: 'Bash', tools: 2, since: '', started: '', last: '' }],
  });
  assert.equal(perm.status, 'qi · OK? Bash');
});

test('summarizeFleet prioritizes approvals, terminal waits, and rate limits in Decisions and surfaces every agent job in LiveWork', () => {
  const futureReset = Math.floor(Date.now() / 1000) + 3600;
  const summary = fleetMod.summarizeFleet({
    hive: { loaded: true, role: 'queen', name: 'Pro', members: [{ name: 'superleo-worker-1', state: 'live' }], tasks: [] },
    runs: [],
    bees: [],
    linked: [],
    attention: [
      { level: 'needs', kind: 'limit', title: 'claude@air hit 5h limit', detail: 'qi · resets 13:10 · Pro', ref: 'claude.air', open: 'coding' },
      { level: 'needs', kind: 'approval', title: 'queen asks to run something', detail: 'rm -rf dist', ref: 'ap-1', open: 'approval' },
    ],
    agenda: [],
    dashboards: [],
    skills: [],
    mcp: [],
    knowledge: 0,
    meter: { total: { name: 'total', tokens: 0, calls: 0, rounds: 0, tokPerSec: 0, fails: 0, live: false }, members: [] },
    busy: false,
    hosts: [
      {
        id: 'pro.local', name: 'Pro.local', kind: 'mac', state: 'live',
        agents: [
          { name: 'core', kind: 'superleo', role: 'standalone', state: 'live' },
          { name: 'agy.core', kind: 'cli', state: 'working', via: 'core' },
          { name: 'codex.core', kind: 'cli', state: 'installed', via: 'core' },
        ],
      },
      {
        id: 'air.local', name: 'air', kind: 'mac', state: 'live',
        agents: [
          { name: 'claude.air', kind: 'cli', state: 'idle', via: 'air' },
          { name: 'agy.air', kind: 'cli', state: 'installed', via: 'air' },
        ],
      },
    ],
    fleet: {
      tokensToday: 1413568,
      runsToday: 2,
      failedToday: 0,
      termTools: 17,
      agents: [
        { id: 'agy', cli: 'agy', termWorking: 1, termTools: 17, doing: 'superleo · run_command' },
        { id: 'claude.air', cli: 'claude', machine: 'air', plan: 'Pro', limited: true, limitKind: '5h', resetsAt: futureReset, termIdle: 1, tokensToday: 1395627 },
        { id: 'agy.air', cli: 'agy', machine: 'air', tokensToday: 17941, runsToday: 1 },
      ],
      sessions: [
        { agentId: 'agy', cli: 'agy', convId: 'term:|agy|s1', sessionId: 's1', project: 'superleo', title: 'Build CEO decisions HUD', state: 'working', tool: 'run_command', source: 'terminal', tools: 17 },
        { agentId: 'claude.air', cli: 'claude', machine: 'air', convId: 'term:air|claude|s2', sessionId: 's2', project: 'qi', title: 'Fix LLVM codegen', state: 'limited', source: 'terminal', limited: true, limitKind: '5h', resetsAt: futureReset },
      ],
    },
  });

  // Decisions: approval comes first (urgent), then 5h quota limit (handoff).
  assert.equal(summary.decisions.length, 2);
  assert.equal(summary.decisions[0].kind, 'approval');
  assert.equal(summary.decisions[0].action, 'approve');
  assert.equal(summary.decisions[1].kind, 'limit');
  assert.equal(summary.decisions[1].action, 'handoff');
  assert.equal(summary.decisions[1].agentId, 'claude.air');

  // LiveWork shows blocked claude@air and working agy with real titles & projects.
  assert.ok(summary.liveWork.some((w) => w.who === 'claude@air' && w.project === 'qi' && w.state === 'limited'));
  assert.ok(summary.liveWork.some((w) => w.who === 'agy' && w.project === 'superleo' && w.task.includes('Build CEO decisions HUD')));

  // ReadyAgents includes idle codex and agy@air so "All" shows the whole fleet.
  assert.ok(summary.readyAgents.some((r) => r.who === 'codex'));
  assert.ok(summary.readyAgents.some((r) => r.who === 'agy@air'));
});
