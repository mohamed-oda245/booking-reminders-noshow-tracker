// Structural checks on the workflow, then the Code-node JavaScript executed in plain Node.
// This does NOT run n8n itself: each Code node is run with a minimal $input stub.
const fs = require('fs');
const assert = require('assert');
let passed = 0;
const t = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };

const wf = JSON.parse(fs.readFileSync('workflows/booking-reminders-noshow.json', 'utf8'));
const runCode = (nodeName, items) => {
  const n = wf.nodes.find((x) => x.name === nodeName);
  const input = { all: () => items, first: () => items[0] };
  return new Function('$input', n.parameters.jsCode)(input);
};
const tracker = require('../src/tracker');
const { dueReminders } = require('../src/reminders');
const { resolve, noShowRate } = require('../src/attendance');
const { followUpQueue } = require('../src/followup');
const NOW = '2026-12-10T18:00:00+02:00';
const rows = JSON.parse(fs.readFileSync('samples/bookings.json', 'utf8'));

t('workflow: unique node names and connections that point at real nodes', () => {
  const names = wf.nodes.map((n) => n.name);
  assert.strictEqual(new Set(names).size, names.length);
  for (const [from, v] of Object.entries(wf.connections)) {
    assert.ok(names.includes(from), 'unknown source ' + from);
    for (const out of v.main) for (const c of out) assert.ok(names.includes(c.node), 'unknown target ' + c.node);
  }
});

t('workflow: has a trigger and embeds no credentials', () => {
  assert.ok(wf.nodes.some((n) => /trigger|webhook/i.test(n.type)));
  assert.ok(!/"credentials"/.test(JSON.stringify(wf)));
});

t('workflow: the three logic nodes are each fed directly by the sample node, so none reads another node\'s output', () => {
  const targets = wf.connections['Sample bookings (replace me)'].main[0].map((c) => c.node).sort();
  assert.deepStrictEqual(targets, ['Due reminders', 'Follow-up queue', 'Resolve attendance']);
  const fed = Object.values(wf.connections).flatMap((v) => v.main.flat().map((c) => c.node));
  for (const n of targets) assert.strictEqual(fed.filter((x) => x === n).length, 1);
});

const sample = runCode('Sample bookings (replace me)', []);
t('sample node returns every row with the pinned clock', () => {
  assert.strictEqual(sample.length, rows.length);
  assert.strictEqual(sample[0].json.now, NOW);
});

const reminders = runCode('Due reminders', sample).map((r) => r.json);
t('reminders: one 24h and one 2h reminder, nothing else', () => {
  assert.deepStrictEqual(reminders.map((r) => r.bookingId + ':' + r.kind), ['BK-1001:24h', 'BK-1002:2h']);
});
t('reminders: Arabic for an Arabic booking, English for an English one', () => {
  assert.match(reminders[0].text, /فاكرينك بكره/);
  assert.match(reminders[1].text, /your appointment is in two hours/);
});
t('reminders: a cancelled booking and an already-reminded booking are skipped', () => {
  const ids = reminders.map((r) => r.bookingId);
  assert.ok(!ids.includes('BK-1003')); // cancelled
  assert.ok(!ids.includes('BK-1007')); // t24 already sent
  assert.ok(!ids.includes('BK-1004')); // no-show
});

const att = runCode('Resolve attendance', sample)[0].json;
t('attendance: attended, no-show, cancelled and pending are split correctly', () => {
  assert.deepStrictEqual(att.resolved.attended, ['BK-1005']);
  assert.deepStrictEqual(att.resolved.noShow.sort(), ['BK-1004', 'BK-1006']);
  assert.deepStrictEqual(att.resolved.cancelled.sort(), ['BK-1003', 'BK-1009']);
  assert.strictEqual(att.resolved.pending.length, 4);
});
t('attendance: no-show rate is 2 of 3 expected visits', () => {
  assert.strictEqual(att.noShowRate, 66.7);
  assert.strictEqual(noShowRate(rows, NOW), 66.7);
});
t('attendance: a booking inside the grace window is still pending', () => {
  const inGrace = resolve([{ id: 'x', startAt: '2026-12-10T17:50:00+02:00', status: 'scheduled' }], NOW);
  assert.deepStrictEqual(inGrace.pending, ['x']);
});

const follow = runCode('Follow-up queue', sample).map((r) => r.json);
t('follow-up: a no-show gets a rebook message, a late cancellation frees the slot', () => {
  // BK-1003 was cancelled 11 hours before the slot and BK-1009 20 hours before, so both free a slot.
  assert.deepStrictEqual(follow.map((f) => f.bookingId + ':' + f.action), ['BK-1003:fill_slot', 'BK-1004:rebook', 'BK-1009:fill_slot']);
  assert.match(follow.find((f) => f.action === 'rebook').text, /وحشنا ناقصينك/);
});

t('tracker: allowed moves pass, impossible ones are refused', () => {
  const b = { id: 'x', status: 'scheduled' };
  assert.strictEqual(tracker.transition(b, { to: 'confirmed', at: NOW }).ok, true);
  assert.strictEqual(tracker.transition({ id: 'y', status: 'attended' }, { to: 'no_show', at: NOW }).ok, false);
  assert.strictEqual(tracker.transition({ id: 'z', status: 'cancelled' }, { to: 'attended', at: NOW }).ok, false);
  assert.strictEqual(tracker.transition({ id: 'w', status: 'no_show' }, { to: 'attended', at: NOW }).ok, true);
});

t('tracker: a confirmation stamps the time it happened', () => {
  const out = tracker.transition({ id: 'x', status: 'scheduled' }, { to: 'confirmed', at: NOW });
  assert.strictEqual(out.booking.confirmedAt, NOW);
});

t('reminders are deterministic for the same clock', () => {
  assert.deepStrictEqual(dueReminders(rows, NOW), dueReminders(rows, NOW));
});

console.log('\n' + passed + ' checks passed');
