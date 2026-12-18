'use strict';
/* InterviewLens front-end — vanilla JS, no build step. */
const $ = (s) => document.querySelector(s);
const S = {
  config: null, hypothesis: '', interviews: [], insights: [], flags: [], synthesis: null, metrics: null,
  usage: { calls: 0, prompt_tokens: 0, completion_tokens: 0, estimated: false, ms: 0 },
  startedAt: null, finishedAt: null, step: 1, openSource: new Set(), redactions: 0,
};
const TYPE_LABEL = { pain: 'pain', workaround: 'workaround', willingness_to_pay: 'willingness to pay', objection: 'objection', other_need: 'other need' };
const V_LABEL = { verified: '✓ quote verified', partial: '≈ quote approximately found', not_found: '⚠ quote NOT found in notes', interviewer_words: '⚠ these are YOUR words, not the customer\'s', human: 'added by you' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------ boot
init();
async function init() {
  try {
    S.config = await (await fetch('/api/config')).json();
    const b = $('#modelBadge');
    b.textContent = S.config.offline ? 'Offline mode · no AI' : `${S.config.model} · ${S.config.plan}`;
    if (!S.config.ready) { b.textContent += ' · API key missing'; b.style.background = '#fde8e6'; }
    if (S.config.paid) {
      b.style.background = '#fde8e6'; b.style.color = '#a1342a';
      b.title = 'Paid pay-per-token API: not allowed for the challenge entry, demo video or judging.';
      const warn = document.createElement('div');
      warn.className = 'error';
      warn.style.margin = '0';
      warn.style.borderRadius = '0';
      warn.textContent = '⚠ Running on a PAID model API (' + S.config.model + '). Fine for your own use, but not for the challenge demo or judging: switch LLM_PROVIDER to a free option (groq, openrouter, deepseek local, ollama).';
      document.querySelector('.top').after(warn);
    }
  } catch { $('#modelBadge').textContent = 'server unreachable'; }
  document.querySelectorAll('[data-goto]').forEach((el) => el.addEventListener('click', () => go(+el.dataset.goto)));
  document.querySelectorAll('#steps button').forEach((el) => el.addEventListener('click', () => go(+el.dataset.step)));
  $('#loadSample').onclick = loadSample;
  $('#files').onchange = addFiles;
  $('#notes').oninput = updateCount;
  $('#runExtract').onclick = runExtract;
  $('#runSynth').onclick = runSynth;
  $('#filter').onchange = renderCards;
  $('#approveVerified').onclick = () => { S.insights.forEach((i) => { if (i.status === 'pending' && i.verification.status === 'verified') i.status = 'approved'; }); renderCards(); };
  $('#addManual').onclick = addManual;
  $('#rationale').oninput = updateDecisionState;
  document.querySelectorAll('input[name=decision]').forEach((r) => (r.onchange = updateDecisionState));
  $('#exportMd').onclick = () => download(`interviewlens-report-${dateStamp()}.md`, buildMarkdown(), 'text/markdown');
  $('#exportJson').onclick = () => download(`interviewlens-data-${dateStamp()}.json`, JSON.stringify(buildJSON(), null, 2), 'application/json');
  setInterval(tick, 1000);
}

function go(n) {
  S.step = n;
  for (let i = 1; i <= 4; i++) $(`#step${i}`).hidden = i !== n;
  document.querySelectorAll('#steps button').forEach((b) => b.classList.toggle('active', +b.dataset.step === n));
  if (n === 4) renderDecision();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function unlock(n) { document.querySelector(`#steps button[data-step="${n}"]`).disabled = false; }
function busy(on, text) { $('#busy').hidden = !on; if (text) $('#busyText').textContent = text; }
function showErr(id, msg) { const el = $(id); el.hidden = !msg; el.textContent = msg || ''; }
function tick() {
  if (!S.startedAt) return;
  const ms = (S.finishedAt || Date.now()) - S.startedAt;
  $('#timer').textContent = `⏱ ${fmtDur(ms)}`;
}
function fmtDur(ms) { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function dateStamp() { return new Date().toISOString().slice(0, 10); }

// ------------------------------------------------------------ step 1: input
async function loadSample() {
  const txt = await (await fetch('/sample.txt')).text();
  $('#hypothesis').value = 'Freelance designers lose 3+ hours a month chasing late client payments, and would pay about €9/month for a tool that automates invoice reminders.';
  $('#notes').value = txt;
  updateCount();
}
async function addFiles(e) {
  const parts = [];
  for (const f of e.target.files) parts.push(`### ${f.name.replace(/\.(txt|md)$/i, '')}\n${(await f.text()).trim()}`);
  $('#notes').value = [$('#notes').value.trim(), ...parts].filter(Boolean).join('\n\n');
  e.target.value = '';
  updateCount();
}
function parseInterviews(text) {
  const t = text.trim();
  if (!t) return [];
  const chunks = t.split(/^###\s*/m).map((c) => c.trim()).filter(Boolean);
  if (!/^###/m.test(t)) return [{ id: 'INT1', label: 'Interview 1', text: t }];
  return chunks.map((c, i) => {
    const nl = c.indexOf('\n');
    const label = (nl < 0 ? c : c.slice(0, nl)).trim() || `Interview ${i + 1}`;
    return { id: `INT${i + 1}`, label, text: nl < 0 ? '' : c.slice(nl + 1).trim() };
  }).filter((iv) => iv.text);
}
function redact(text) {
  let n = 0;
  const out = text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, () => (n++, '[email]'))
    .replace(/https?:\/\/\S+/g, () => (n++, '[url]'))
    .replace(/(?<!\w)\+?\d[\d\s().-]{7,}\d(?!\w)/g, () => (n++, '[phone]'));
  return { text: out, n };
}
function updateCount() {
  const n = parseInterviews($('#notes').value).length;
  $('#ivCount').textContent = n ? `${n} interview${n > 1 ? 's' : ''} detected` : '';
}

async function runExtract() {
  showErr('#err1');
  const hypothesis = $('#hypothesis').value.trim();
  let interviews = parseInterviews($('#notes').value);
  if (!hypothesis) return showErr('#err1', 'Write your hypothesis first — the agent needs to know what you are testing.');
  if (!interviews.length) return showErr('#err1', 'Paste at least one interview (or load the sample).');
  S.redactions = 0;
  if ($('#redact').checked) interviews = interviews.map((iv) => { const r = redact(iv.text); S.redactions += r.n; return { ...iv, text: r.text }; });
  S.hypothesis = hypothesis; S.interviews = interviews; S.synthesis = null; S.finishedAt = null;
  S.startedAt = S.startedAt || Date.now();
  S.usage = { calls: 0, prompt_tokens: 0, completion_tokens: 0, estimated: false, ms: 0 };
  busy(true, `Reading ${interviews.length} interview(s) and checking every quote…`);
  try {
    const r = await api('/api/extract', { hypothesis, interviews });
    addUsage(r.usage);
    S.insights = r.insights.map((i) => ({ ...i, status: 'pending', human_note: '', edited: false, original_summary: i.summary, checked_source: false }));
    S.flags = r.interviewer_flags || [];
    S.openSource.clear();
    renderFlags(); renderCards(); unlock(2); go(2);
  } catch (e) { showErr('#err1', e.message); }
  finally { busy(false); }
}

// ------------------------------------------------------------ step 2: review (human checkpoint 1)
function renderFlags() {
  const parts = [];
  if (S.redactions) parts.push(`<li>🔒 ${S.redactions} email/phone/URL item(s) were redacted before anything was sent to the model.</li>`);
  for (const f of S.flags) parts.push(`<li><b>${esc(f.interview_label)}</b> — “${esc(f.question)}” <span class="t objection">${esc(f.issue)}</span> <span class="muted">${esc(f.why)}</span></li>`);
  $('#flags').innerHTML = parts.length ? `<div class="flagbox"><b>Check your interviewing</b> <span class="muted">— answers to leading or hypothetical questions are weak evidence.</span><ul>${parts.join('')}</ul></div>` : '';
}
function flagged(i) { return !['verified', 'human'].includes(i.verification.status); }
function renderCards() {
  const f = $('#filter').value;
  const list = S.insights.filter((i) => f === 'all' || (f === 'flagged' ? flagged(i) : i.status === f));
  $('#cards').innerHTML = list.length ? list.map(cardHTML).join('') : '<p class="muted">No cards in this view.</p>';
  list.forEach(bindCard);
  updateReviewState();
}
function cardHTML(i) {
  const iv = S.interviews.find((x) => x.id === i.interview_id);
  const needsCheck = flagged(i);
  return `<div class="card ${i.status}" id="card-${i.id}">
    <div class="head"><span class="id">${i.id}</span>
      <span class="t ${i.type}">${TYPE_LABEL[i.type] || i.type}</span>
      <span class="t ${i.stance}">${i.stance}</span>
      <span class="t">severity ${i.severity}/5</span>
      <span class="v ${i.verification.status}">${V_LABEL[i.verification.status] || i.verification.status}${i.verification.status === 'partial' ? ` (${Math.round(i.verification.score * 100)}%)` : ''}</span>
      <span class="spacer"></span><span class="muted">${esc(i.interview_label)}</span></div>
    <textarea class="sum" rows="1" title="Edit the summary if the agent got it wrong">${esc(i.summary)}</textarea>
    ${i.quote ? `<blockquote>“${esc(i.quote)}”</blockquote>` : ''}
    ${i.reasoning ? `<div class="why"><b>Agent's reasoning:</b> ${esc(i.reasoning)}</div>` : ''}
    <div class="actions">
      ${iv ? `<button class="small ghost src">${S.openSource.has(i.id) ? 'Hide' : 'Show'} in source</button>` : ''}
      <select class="small type">${Object.keys(TYPE_LABEL).map((t) => `<option value="${t}" ${t === i.type ? 'selected' : ''}>${TYPE_LABEL[t]}</option>`).join('')}</select>
      <select class="small stance">${['supports', 'contradicts', 'neutral'].map((t) => `<option ${t === i.stance ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <input type="text" class="note" placeholder="Your note (optional) — e.g. 'came after a leading question'" value="${esc(i.human_note)}">
    </div>
    <div class="actions">
      ${needsCheck && i.source !== 'human' ? `<label class="check"><input type="checkbox" class="chk" ${i.checked_source ? 'checked' : ''}> I checked this against my notes myself</label>` : ''}
      <span class="spacer"></span>
      <button class="small bad rej">${i.status === 'rejected' ? 'Rejected' : 'Reject'}</button>
      <button class="small ok app" ${needsCheck && i.source !== 'human' && !i.checked_source ? 'disabled title="Tick the box first: this quote could not be verified"' : ''}>${i.status === 'approved' ? 'Approved ✓' : 'Approve'}</button>
    </div>
    ${S.openSource.has(i.id) && iv ? `<div class="source">${highlight(iv.text, i.quote)}</div>` : ''}
  </div>`;
}
function bindCard(i) {
  const el = $(`#card-${i.id}`);
  const q = (s) => el.querySelector(s);
  q('.sum').oninput = (e) => { i.summary = e.target.value; i.edited = i.summary !== i.original_summary; };
  q('.note').oninput = (e) => { i.human_note = e.target.value; };
  q('.type').onchange = (e) => { i.type = e.target.value; i.edited = true; };
  q('.stance').onchange = (e) => { i.stance = e.target.value; i.edited = true; };
  if (q('.src')) q('.src').onclick = () => { S.openSource.has(i.id) ? S.openSource.delete(i.id) : S.openSource.add(i.id); rerender(i); };
  if (q('.chk')) q('.chk').onchange = (e) => { i.checked_source = e.target.checked; rerender(i); };
  q('.app').onclick = () => { i.status = i.status === 'approved' ? 'pending' : 'approved'; rerender(i); };
  q('.rej').onclick = () => { i.status = i.status === 'rejected' ? 'pending' : 'rejected'; rerender(i); };
}
function rerender(i) {
  const el = $(`#card-${i.id}`);
  const tmp = document.createElement('div'); tmp.innerHTML = cardHTML(i);
  el.replaceWith(tmp.firstElementChild); bindCard(i); updateReviewState();
}
function highlight(text, quote) {
  const lower = text.toLowerCase(), ql = String(quote || '').toLowerCase().trim();
  const idx = ql ? lower.indexOf(ql) : -1;
  if (idx < 0) return esc(text) + (quote ? '\n\n<span class="muted">(exact quote not found in this interview — compare manually)</span>' : '');
  return esc(text.slice(0, idx)) + '<mark>' + esc(text.slice(idx, idx + ql.length)) + '</mark>' + esc(text.slice(idx + ql.length));
}
function updateReviewState() {
  const total = S.insights.length;
  const a = S.insights.filter((i) => i.status === 'approved').length;
  const r = S.insights.filter((i) => i.status === 'rejected').length;
  const p = total - a - r;
  const fl = S.insights.filter(flagged).length;
  $('#reviewProgress').textContent = `${total} cards · ${a} approved · ${r} rejected · ${p} pending · ${fl} with unverified quotes`;
  const ok = total > 0 && p === 0 && a > 0;
  $('#runSynth').disabled = !ok;
  $('#synthHint').textContent = ok ? '' : p ? `Review ${p} more card(s) to continue` : total ? 'Approve at least one card' : 'No evidence found — add an insight manually or go back';
}
function addManual() {
  const ivs = S.interviews;
  const pick = prompt(`Which interview? Enter a number 1–${ivs.length}:\n` + ivs.map((iv, k) => `${k + 1}. ${iv.label}`).join('\n'), '1');
  const iv = ivs[(parseInt(pick, 10) || 0) - 1];
  if (!iv) return;
  const summary = prompt('What did the agent miss? (one sentence)');
  if (!summary) return;
  const quote = prompt('Paste the exact supporting words from the notes (optional):') || '';
  const n = S.insights.reduce((m, i) => Math.max(m, parseInt(i.id.slice(1), 10) || 0), 0) + 1;
  const ins = { id: `I${n}`, interview_id: iv.id, interview_label: iv.label, type: 'pain', stance: 'neutral', severity: 3, summary, quote, reasoning: '', verification: { status: 'human', score: 1 }, status: 'approved', human_note: 'Added by founder', edited: false, original_summary: summary, source: 'human', checked_source: true };
  S.insights.push(ins); $('#filter').value = 'all'; renderCards();
  $(`#card-${ins.id}`).scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ------------------------------------------------------------ step 3: synthesis
async function runSynth() {
  showErr('#err2');
  const approved = S.insights.filter((i) => i.status === 'approved');
  busy(true, `Synthesizing ${approved.length} approved insight(s)…`);
  try {
    const r = await api('/api/synthesize', {
      hypothesis: S.hypothesis, insights: approved, interviews_total: S.interviews.length,
      rejected_count: S.insights.filter((i) => i.status === 'rejected').length, interviewer_flags: S.flags,
    });
    addUsage(r.usage);
    S.synthesis = r.synthesis; S.metrics = r.metrics;
    S.synthesis.next_questions.forEach((q) => (q.keep = true));
    renderSynthesis(); unlock(3); unlock(4); go(3);
  } catch (e) { showErr('#err2', e.message); }
  finally { busy(false); }
}
function refs(ids) { return (ids || []).map((id) => `<span class="ref" data-ref="${id}" title="${esc(insightById(id)?.quote || '')}">${id}</span>`).join(''); }
function insightById(id) { return S.insights.find((i) => i.id === id); }
function renderSynthesis() {
  const s = S.synthesis, m = S.metrics;
  const leanTxt = { supported: 'Supported', mixed: 'Mixed', not_supported: 'Not supported', insufficient_evidence: 'Insufficient evidence' }[s.assessment.leaning];
  $('#synthOut').innerHTML = `
  <div class="box"><h3>Facts computed by code <span class="muted">(not by the model)</span></h3>
    <div class="metrics">
      <div class="metric"><b>${m.interviews_total}</b>interviews</div>
      <div class="metric"><b>${m.approved_insights}</b>approved insights</div>
      <div class="metric"><b>${m.rejected_insights}</b>rejected by you</div>
      <div class="metric"><b>${m.interviews_supporting}</b>interviews with supporting evidence</div>
      <div class="metric"><b>${m.interviews_contradicting}</b>interviews with contradicting evidence</div>
      <div class="metric"><b>${m.verified_quotes}/${m.approved_insights}</b>quotes verified</div>
    </div>
    ${m.warnings.length ? `<ul class="warns">${m.warnings.map((w) => `<li>⚠ ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${s.invented_ids_removed.length ? `<p class="muted">Removed ${s.invented_ids_removed.length} citation(s) the model invented: ${esc(s.invented_ids_removed.join(', '))}</p>` : ''}
  </div>
  <div class="box"><h3>Agent's leaning <span class="muted">— a suggestion, not a decision</span></h3>
    <div class="lean ${s.assessment.leaning}">${leanTxt} <span class="muted">(confidence: ${s.assessment.confidence})</span></div>
    <p>${linkify(s.assessment.reasoning)}</p>
    ${s.assessment.what_would_change_my_mind ? `<p class="muted"><b>What would change this:</b> ${linkify(s.assessment.what_would_change_my_mind)}</p>` : ''}
  </div>
  <div class="grid">
    <div class="box"><h3>Evidence for</h3><ul>${s.evidence_for.map((e) => `<li>${esc(e.point)} ${refs(e.insight_ids)}</li>`).join('') || '<li class="muted">None</li>'}</ul></div>
    <div class="box"><h3>Evidence against</h3><ul>${s.evidence_against.map((e) => `<li>${esc(e.point)} ${refs(e.insight_ids)}</li>`).join('') || '<li class="muted">None</li>'}</ul></div>
  </div>
  <div class="box"><h3>Patterns <span class="muted">— strength recomputed from how many different interviews back each one</span></h3><ul>
    ${s.themes.map((t) => `<li><b>${esc(t.name)}</b> <span class="t ${t.strength === 'strong' ? 'supports' : t.strength === 'weak' ? 'contradicts' : ''}">${t.strength} · ${t.interview_count} interview(s)</span>${t.model_said && t.model_said !== t.strength ? ` <span class="muted">(model claimed ${esc(t.model_said)})</span>` : ''}<br>${esc(t.summary)} ${refs(t.insight_ids)}</li>`).join('')}
  </ul></div>
  <div class="grid">
    <div class="box"><h3>😈 Devil's advocate</h3><p>${linkify(s.devils_advocate)}</p></div>
    <div class="box"><h3>Blind spots</h3><ul>${s.blind_spots.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>
  </div>
  <div class="box"><h3>Suggested next interview questions</h3><ul>${s.next_questions.map((q) => `<li><b>${esc(q.question)}</b><br><span class="muted">${esc(q.why)}${q.tests ? ` · tests: ${esc(q.tests)}` : ''}</span></li>`).join('')}</ul></div>`;
  $('#synthOut').querySelectorAll('.ref').forEach((el) => (el.onclick = () => jumpTo(el.dataset.ref)));
}
function linkify(text) { return esc(text).replace(/\bI(\d+)\b/g, (m) => (insightById(m) ? `<span class="ref" data-ref="${m}" title="${esc(insightById(m).quote)}">${m}</span>` : m)); }
function jumpTo(id) {
  go(2); $('#filter').value = 'all'; renderCards();
  const el = $(`#card-${id}`); if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1300);
}

// ------------------------------------------------------------ step 4: decision (human checkpoint 2)
function renderDecision() {
  if (!S.synthesis) return;
  const a = S.synthesis.assessment;
  $('#leaningRecap').innerHTML = `<p class="muted">Agent's leaning: <b>${a.leaning.replace(/_/g, ' ')}</b> (confidence ${a.confidence}). ${S.metrics.warnings.length ? S.metrics.warnings.length + ' warning(s) on the synthesis page.' : ''}</p>`;
  $('#qPick').innerHTML = S.synthesis.next_questions.map((q, k) => `<label class="qitem"><input type="checkbox" data-q="${k}" ${q.keep ? 'checked' : ''}><span>${esc(q.question)}<small>${esc(q.why)}</small></span></label>`).join('');
  $('#qPick').querySelectorAll('input').forEach((c) => (c.onchange = () => (S.synthesis.next_questions[+c.dataset.q].keep = c.checked)));
  updateDecisionState();
}
function decision() { return document.querySelector('input[name=decision]:checked')?.value || ''; }
function updateDecisionState() {
  const ok = decision() && $('#rationale').value.trim().length >= 30;
  $('#exportMd').disabled = !ok; $('#exportJson').disabled = !ok;
}
function agreement() {
  const map = { supported: 'Persevere', not_supported: 'Drop', mixed: 'Refine & re-interview', insufficient_evidence: 'Refine & re-interview' };
  return map[S.synthesis.assessment.leaning] === decision();
}
function markFinished() {
  if (!S.finishedAt) S.finishedAt = Date.now();
  const ms = S.finishedAt - S.startedAt;
  const baseline = S.interviews.length * 29; // minutes — see docs/TIME_SAVED.md
  const saved = Math.max(0, baseline - ms / 60000);
  $('#timeSaved').innerHTML = `<div class="saved"><b>Time for this run: ${fmtDur(ms)}</b> (including your review). Estimated manual baseline for ${S.interviews.length} interview(s): ~${baseline} min → <b>~${Math.round(saved)} min saved</b>. <span class="muted">Model usage: ${S.usage.calls} call(s), ${S.usage.prompt_tokens + S.usage.completion_tokens} tokens${S.usage.estimated ? ' (estimated)' : ''}.</span></div>`;
}

// ------------------------------------------------------------ export
function buildJSON() {
  markFinished();
  return {
    generated_at: new Date().toISOString(), tool: 'InterviewLens', model: S.config, hypothesis: S.hypothesis,
    decision: { by: 'human', choice: decision(), rationale: $('#rationale').value.trim(), agent_leaning: S.synthesis.assessment.leaning, agreed_with_agent: agreement() },
    metrics: S.metrics, synthesis: S.synthesis, insights: S.insights, interviewer_flags: S.flags,
    run: { duration_ms: S.finishedAt - S.startedAt, usage: S.usage, redactions: S.redactions },
  };
}
function buildMarkdown() {
  markFinished();
  const s = S.synthesis, m = S.metrics;
  const approved = S.insights.filter((i) => i.status === 'approved');
  const rejected = S.insights.filter((i) => i.status === 'rejected');
  const L = [];
  L.push(`# Customer discovery report`, '', `_Generated ${new Date().toLocaleString()} with InterviewLens (${S.config.model}, ${S.config.plan}). The decision below was made by a human._`, '');
  if (S.config.paid) L.push(`> ⚠ This run used a paid model API. It is not a run of the free challenge configuration.`, '');
  L.push(`## Hypothesis`, '', `> ${S.hypothesis}`, '');
  L.push(`## Decision (human)`, '', `**${decision()}** — ${$('#rationale').value.trim()}`, '', `Agent's leaning was **${s.assessment.leaning.replace(/_/g, ' ')}** (confidence ${s.assessment.confidence}). Founder ${agreement() ? 'agreed' : '**overrode the agent**'}.`, '');
  L.push(`## Facts`, '', `- Interviews: ${m.interviews_total} (${m.interviews_supporting} with supporting, ${m.interviews_contradicting} with contradicting evidence)`, `- Insights approved: ${m.approved_insights} · rejected by founder: ${m.rejected_insights} · quotes verified word-for-word: ${m.verified_quotes}/${m.approved_insights}`);
  m.warnings.forEach((w) => L.push(`- ⚠ ${w}`));
  L.push('', `## Agent's reasoning`, '', s.assessment.reasoning, '', `**What would change this:** ${s.assessment.what_would_change_my_mind}`, '');
  L.push(`### Evidence for`, ...s.evidence_for.map((e) => `- ${e.point} (${e.insight_ids.join(', ')})`), '');
  L.push(`### Evidence against`, ...s.evidence_against.map((e) => `- ${e.point} (${e.insight_ids.join(', ')})`), '');
  L.push(`### Patterns`, ...s.themes.map((t) => `- **${t.name}** — ${t.strength}, ${t.interview_count} interview(s): ${t.summary} (${t.insight_ids.join(', ')})`), '');
  L.push(`### Devil's advocate`, '', s.devils_advocate, '', `### Blind spots`, ...s.blind_spots.map((b) => `- ${b}`), '');
  L.push(`## Next interview questions (selected by founder)`, ...s.next_questions.filter((q) => q.keep).map((q) => `- ${q.question}  \n  _${q.why}_`), '');
  L.push(`## Evidence log`, '', `| id | interview | type | stance | summary | quote | check | founder note |`, `|---|---|---|---|---|---|---|---|`);
  const cell = (x) => String(x || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  approved.forEach((i) => L.push(`| ${i.id} | ${cell(i.interview_label)} | ${i.type} | ${i.stance} | ${cell(i.summary)}${i.edited ? ' ✎' : ''} | “${cell(i.quote)}” | ${i.verification.status} | ${cell(i.human_note)} |`));
  if (rejected.length) { L.push('', `### Rejected by founder`); rejected.forEach((i) => L.push(`- ${i.id} — ${i.summary}${i.human_note ? ` (_${i.human_note}_)` : ''}`)); }
  if (S.flags.length) { L.push('', `### Leading / hypothetical questions detected`); S.flags.forEach((f) => L.push(`- ${f.interview_label}: “${f.question}” — ${f.issue}`)); }
  L.push('', `---`, `Run time ${fmtDur(S.finishedAt - S.startedAt)} · ${S.usage.calls} model call(s) · ${S.usage.prompt_tokens + S.usage.completion_tokens} tokens${S.usage.estimated ? ' (estimated)' : ''} · ${S.redactions} redaction(s).`);
  return L.join('\n');
}
function download(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ------------------------------------------------------------ net
async function api(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
function addUsage(u) { if (!u) return; for (const k of ['calls', 'prompt_tokens', 'completion_tokens', 'ms']) S.usage[k] += u[k] || 0; S.usage.estimated ||= u.estimated; }
