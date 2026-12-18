'use strict';
// Unit tests for the deterministic guardrails + an end-to-end run against the configured provider.
// Usage: node test/run-test.js            (unit tests only)
//        node test/run-test.js --e2e      (also calls the running server at http://localhost:3000)
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { verifyQuote, parseJSONLoose, sanitizeSynthesis, computeMetrics, cleanInsight } = require('../server.js');

const iv = 'Q: Don\'t you find chasing payments frustrating?\nMarco: Not really, to be honest. Most of my work is through an agency.';
assert.equal(verifyQuote('Not really, to be honest.', iv).status, 'verified');
assert.equal(verifyQuote('not really — to be honest', iv).status, 'verified', 'punctuation/case tolerant');
assert.equal(verifyQuote("Don't you find chasing payments frustrating?", iv).status, 'interviewer_words');
assert.equal(verifyQuote('I absolutely hate chasing payments every week', iv).status, 'not_found');
assert.equal(verifyQuote('Most of my work comes through an agency', iv).status, 'partial');
assert.equal(cleanInsight({ quote: "Marco: 'Not really, to be honest.'" }, { id: 'INT2', label: 'M', text: iv }).verification.status, 'verified', 'speaker prefix + quote marks stripped');
assert.deepEqual(parseJSONLoose('```json\n{"a":1}\n```'), { a: 1 });
assert.deepEqual(parseJSONLoose('<think>hmm</think> sure: {"a":2} done'), { a: 2 });

const approved = [
  { id: 'I1', interview_id: 'INT1', stance: 'supports', type: 'pain', verification: { status: 'verified' } },
  { id: 'I2', interview_id: 'INT2', stance: 'contradicts', type: 'objection', verification: { status: 'verified' } },
];
const m = computeMetrics(approved, 2, 1, []);
assert.equal(m.interviews_supporting, 1);
assert.ok(m.warnings.some((w) => /Small sample/.test(w)));
const s = sanitizeSynthesis({ themes: [{ name: 'x', insight_ids: ['I1', 'I99'], strength: 'strong' }], assessment: { leaning: 'supported', confidence: 'high' } }, approved, m);
assert.deepEqual(s.themes[0].insight_ids, ['I1'], 'invented ids removed');
assert.equal(s.themes[0].strength, 'weak', 'strength recomputed from interview coverage');
assert.equal(s.assessment.confidence, 'medium', 'high confidence capped for small samples');
assert.deepEqual(s.invented_ids_removed, ['I99']);
const junk = sanitizeSynthesis({ themes: [null, { name: 'y', insight_ids: ['I2'] }], evidence_for: [null], blind_spots: 'none', next_questions: [null], assessment: null }, approved, m);
assert.equal(junk.themes.length, 1, 'null themes ignored');
assert.deepEqual(junk.blind_spots, [], 'non-array blind spots ignored');
console.log('unit tests: OK');

if (process.argv.includes('--e2e')) (async () => {
  const notes = fs.readFileSync(path.join(__dirname, '..', 'samples', 'freelance-invoicing.txt'), 'utf8');
  const interviews = notes.split(/^###\s*/m).filter((c) => c.trim()).map((c, i) => ({ id: `INT${i + 1}`, label: c.split('\n')[0].trim(), text: c.split('\n').slice(1).join('\n').trim() }));
  const hypothesis = 'Freelance designers lose 3+ hours a month chasing late client payments, and would pay about €9/month for a tool that automates invoice reminders.';
  const post = (u, b) => new Promise((resolve, reject) => {
    const req = require('node:http').request((process.env.BASE || 'http://localhost:3000') + u, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { try { const j = JSON.parse(d); res.statusCode >= 400 ? reject(new Error(j.error)) : resolve(j); } catch (e) { reject(e); } });
    });
    req.on('error', reject); req.end(JSON.stringify(b));
  });
  let t = Date.now();
  const ex = await post('/api/extract', { hypothesis, interviews });
  const counts = ex.insights.reduce((a, i) => ((a[i.verification.status] = (a[i.verification.status] || 0) + 1), a), {});
  console.log(`extract: ${ex.insights.length} insights in ${Date.now() - t} ms`, counts, `flags=${ex.interviewer_flags.length}`, ex.usage);
  ex.insights.slice(0, 4).forEach((i) => console.log(`  ${i.id} [${i.type}/${i.stance}] ${i.verification.status}: "${i.quote}"`));
  // simulate the human: approve only verified quotes
  const approved = ex.insights.filter((i) => i.verification.status === 'verified');
  t = Date.now();
  const sy = await post('/api/synthesize', { hypothesis, insights: approved, interviews_total: interviews.length, rejected_count: ex.insights.length - approved.length, interviewer_flags: ex.interviewer_flags });
  console.log(`synthesize: ${Date.now() - t} ms`, sy.usage);
  console.log('  leaning:', sy.synthesis.assessment, '\n  themes:', sy.synthesis.themes.map((x) => `${x.name} (${x.strength})`), '\n  next q:', sy.synthesis.next_questions.map((q) => q.question), '\n  removed ids:', sy.synthesis.invented_ids_removed, '\n  warnings:', sy.metrics.warnings);
})().catch((e) => { console.error('E2E FAILED:', e.message); process.exit(1); });
