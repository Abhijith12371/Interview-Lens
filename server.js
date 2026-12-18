'use strict';
/*
 * InterviewLens — a customer-discovery agent for early-stage founders.
 * Zero dependencies: Node 18+ only. Run: node server.js
 *
 * Pipeline:
 *   1. EXTRACT    (LLM, one call per interview)  -> candidate insights with verbatim quotes
 *   2. VERIFY     (deterministic code)           -> every quote is checked against the source text
 *   3. CHECKPOINT (human)                        -> founder approves / edits / rejects each insight
 *   4. SYNTHESIZE (LLM, one call)                -> patterns, evidence for/against, next questions
 *   5. METRICS    (deterministic code)           -> counts the model cannot inflate
 *   6. CHECKPOINT (human)                        -> founder makes and justifies the decision
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
loadEnv(path.join(ROOT, '.env'));

// ---------------------------------------------------------------- config
const PRESETS = {
  // DeepSeek-R1 (MIT-licensed open weights) via Ollama on the user's machine. The paid DeepSeek API is NOT used.
  deepseek: { baseUrl: 'http://localhost:11434/v1', model: 'deepseek-r1:7b', needsKey: false, plan: 'DeepSeek-R1 open-weight, runs locally' },
  // PAID pay-per-token API. Optional, for the user's own runs only — NOT part of the challenge entry (Equal Access rule).
  'deepseek-api': { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', needsKey: true, plan: 'PAID DeepSeek API (not challenge-eligible)', paid: true },
  groq: { baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', needsKey: true, plan: 'Groq free tier' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemma-4-31b-it:free', needsKey: true, plan: 'OpenRouter free model' },
  ollama: { baseUrl: 'http://localhost:11434/v1', model: 'llama3.2', needsKey: false, plan: 'Open-weight, runs locally' },
  mock: { baseUrl: '', model: 'offline heuristic (no AI)', needsKey: false, plan: 'No model: keyword heuristics' },
};
const providerName = (process.env.LLM_PROVIDER || (process.env.LLM_API_KEY ? 'groq' : 'mock')).toLowerCase();
const preset = PRESETS[providerName] || { baseUrl: '', model: '', needsKey: false, plan: 'Custom OpenAI-compatible endpoint' };
const CFG = {
  provider: providerName,
  baseUrl: (process.env.LLM_BASE_URL || preset.baseUrl).replace(/\/+$/, ''),
  model: process.env.LLM_MODEL || preset.model,
  apiKey: process.env.LLM_API_KEY || '',
  needsKey: preset.needsKey,
  paid: !!preset.paid,
  plan: preset.plan,
};
const PORT = Number(process.env.PORT || 3000);
const IS_LOCAL = /localhost|127\.0\.0\.1/.test(CFG.baseUrl);
const MAX_INTERVIEW_CHARS = 12000;
const INTERVIEWER_PREFIX = /^\s*(q|interviewer|me|founder)\s*[:\-–]/i;

// ---------------------------------------------------------------- prompts
const EXTRACT_SYSTEM = `You are a customer-discovery analyst helping an early-stage founder.
You read ONE customer interview and extract evidence that is relevant to the founder's hypothesis.

Rules — follow all of them:
1. Only extract what the INTERVIEWEE actually said. Lines starting with "Q:", "Interviewer:" or "Me:" are the founder speaking — never use them as evidence.
2. Every insight MUST include "quote": an EXACT, character-for-character substring copied from the interviewee's words (one or two sentences, max 40 words). Do not paraphrase, fix grammar, or merge sentences. If you cannot quote it, do not include the insight.
3. Do not infer feelings, numbers or intentions that are not stated. No speculation.
4. Include evidence AGAINST the hypothesis as carefully as evidence for it. Disconfirming evidence is the most valuable kind.
5. type is one of: "pain" (a problem they experience), "workaround" (what they do today), "willingness_to_pay" (explicit statement about paying / price), "objection" (reason they would not use or buy), "other_need" (a different problem they care about more).
6. stance relative to the hypothesis: "supports", "contradicts" or "neutral".
7. severity: 1 (minor) to 5 (critical), based only on the interviewee's own words.
8. Also flag interviewer questions that are leading or hypothetical (e.g. "Don't you find X frustrating?", "Would you pay for...?") in "interviewer_flags" — these weaken the evidence they produce.

Return ONLY a JSON object with this shape:
{"insights":[{"type":"pain","summary":"short neutral summary (max 20 words)","quote":"exact words","stance":"supports","severity":3,"reasoning":"one sentence: why this matters for the hypothesis"}],
 "interviewer_flags":[{"question":"exact question text","issue":"leading | hypothetical | double-barrelled","why":"one sentence"}]}`;

const SYNTH_SYSTEM = `You are a rigorous customer-discovery coach. The founder has ALREADY reviewed and approved the insights below; some carry the founder's own notes — take those seriously.
Your job is to help the founder think, NOT to make the decision for them.

Rules:
1. Base every claim only on the approved insights. Cite them by id, e.g. ["I3","I7"]. Never invent ids, quotes, numbers or interviews.
2. Group insights into patterns (themes). A theme is "strong" only if it appears in 3+ different interviews, "moderate" with 2, "weak" with 1.
3. Give evidence FOR and AGAINST the hypothesis with equal care.
4. Give a "leaning" (supported | mixed | not_supported | insufficient_evidence) with confidence (low | medium | high). With fewer than 5 interviews, confidence cannot be "high".
5. Play devil's advocate: the strongest honest argument that the founder is fooling themselves.
6. Name blind spots: segments, questions or behaviours the interviews did not cover.
7. Propose 4-6 next interview questions. They must be about PAST BEHAVIOUR, not hypotheticals (ask "When did that last happen? What did you do?" — never "Would you use...?").

Return ONLY a JSON object with this shape:
{"themes":[{"name":"...","insight_ids":["I1"],"strength":"strong","summary":"..."}],
 "evidence_for":[{"point":"...","insight_ids":["I1"]}],
 "evidence_against":[{"point":"...","insight_ids":["I2"]}],
 "assessment":{"leaning":"mixed","confidence":"low","reasoning":"2-4 sentences citing ids","what_would_change_my_mind":"..."},
 "devils_advocate":"...",
 "blind_spots":["..."],
 "next_questions":[{"question":"...","why":"...","tests":"which theme or assumption"}]}`;

// ---------------------------------------------------------------- LLM client (OpenAI-compatible)
async function chatJSON(system, user) {
  if (CFG.needsKey && !CFG.apiKey) throw new Error(`LLM_API_KEY is missing for provider "${CFG.provider}". See README.`);
  const headers = { 'Content-Type': 'application/json' };
  if (CFG.apiKey) headers.Authorization = `Bearer ${CFG.apiKey}`;
  if (CFG.provider === 'openrouter') { headers['HTTP-Referer'] = 'http://localhost'; headers['X-Title'] = 'InterviewLens'; }
  let useJsonMode = true;
  for (let attempt = 0; attempt < 4; attempt++) {
    const body = {
      model: CFG.model,
      temperature: 0.1,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    };
    if (useJsonMode) body.response_format = { type: 'json_object' };
    // Local models can take minutes per call: stream so headers arrive at once (Node's fetch drops
    // responses whose headers take longer than 5 minutes).
    const streaming = IS_LOCAL;
    if (streaming) { body.stream = true; body.stream_options = { include_usage: true }; }
    const t0 = Date.now();
    let res;
    try {
      res = await fetch(`${CFG.baseUrl}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) });
    } catch (e) {
      throw new Error(IS_LOCAL
        ? `Cannot reach the local model at ${CFG.baseUrl}. Is Ollama running? Install it from https://ollama.com and run: ollama pull ${CFG.model}`
        : `Cannot reach ${CFG.baseUrl}: ${e.message}`);
    }
    if (res.status === 429 && attempt < 3) {
      const wait = Math.min(20, Number(res.headers.get('retry-after')) || 5 * (attempt + 1));
      console.warn(`[llm] rate limited, retrying in ${wait}s`);
      await sleep(wait * 1000);
      continue;
    }
    if (!res.ok) {
      const text = await res.text();
      if (res.status === 400 && useJsonMode && /response_format|json/i.test(text)) { useJsonMode = false; continue; }
      throw new Error(`LLM error ${res.status}: ${text.slice(0, 300)}`);
    }
    const data = streaming ? await readStream(res) : await res.json();
    const content = data?.choices?.[0]?.message?.content || '';
    const json = parseJSONLoose(content);
    if (!json) {
      if (attempt < 2) { useJsonMode = false; continue; }
      throw new Error('Model did not return valid JSON. Try a larger model.');
    }
    return {
      json,
      usage: {
        calls: 1,
        prompt_tokens: data?.usage?.prompt_tokens || estimateTokens(system + user),
        completion_tokens: data?.usage?.completion_tokens || estimateTokens(content),
        estimated: !data?.usage,
        ms: Date.now() - t0,
      },
    };
  }
  throw new Error('LLM request failed after retries.');
}

/** Reads an OpenAI-style SSE stream into the same shape as a non-streamed response. */
async function readStream(res) {
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '', content = '', usage = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const j = JSON.parse(payload);
        content += j?.choices?.[0]?.delta?.content || '';
        if (j.usage) usage = j.usage;
      } catch { /* ignore keep-alive / partial lines */ }
    }
  }
  return { choices: [{ message: { content } }], usage };
}

function parseJSONLoose(text) {
  if (!text) return null;
  let t = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').trim(); // reasoning models
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '');
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* ignore */ } }
  return null;
}

// ---------------------------------------------------------------- deterministic verification
function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"')
    .replace(/[^\p{L}\p{N}'€£$% ]+/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}
function splitSpeakers(text) {
  const interviewer = [], interviewee = [];
  for (const line of String(text).split(/\r?\n/)) (INTERVIEWER_PREFIX.test(line) ? interviewer : interviewee).push(line);
  return { interviewer: interviewer.join('\n'), interviewee: interviewee.join('\n') };
}
function bestOverlap(q, s) {
  const qt = q.split(' '), st = s.split(' ');
  if (!qt.length || !st.length) return 0;
  let best = 0;
  const span = qt.length + 4;
  for (let i = 0; i <= Math.max(0, st.length - qt.length); i++) {
    const win = new Set(st.slice(i, i + span));
    let hit = 0;
    for (const w of qt) if (win.has(w)) hit++;
    best = Math.max(best, hit / qt.length);
    if (best === 1) break;
  }
  return best;
}
/** Checks a quote against the interview. Statuses: verified | partial | interviewer_words | not_found */
function verifyQuote(quote, interviewText) {
  const q = norm(quote);
  if (!q) return { status: 'not_found', score: 0 };
  const { interviewer, interviewee } = splitSpeakers(interviewText);
  const ee = norm(interviewee), er = norm(interviewer);
  if (ee.includes(q)) return { status: 'verified', score: 1 };
  if (er.includes(q)) return { status: 'interviewer_words', score: 1 };
  const score = bestOverlap(q, ee);
  if (score >= 0.8) return { status: 'partial', score: round2(score) };
  return { status: 'not_found', score: round2(score) };
}

const TYPES = ['pain', 'workaround', 'willingness_to_pay', 'objection', 'other_need'];
const STANCES = ['supports', 'contradicts', 'neutral'];
function cleanInsight(raw, interview) {
  // Models sometimes prepend the speaker ("Aisha: ...") or wrap the quote in quote marks — strip both.
  const quote = String(raw.quote || '').trim()
    .replace(/^[\p{L}][\p{L} .'-]{0,30}:\s*/u, '')
    .replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, '')
    .trim();
  return {
    interview_id: interview.id,
    interview_label: interview.label,
    type: TYPES.includes(raw.type) ? raw.type : 'other_need',
    stance: STANCES.includes(raw.stance) ? raw.stance : 'neutral',
    severity: Math.min(5, Math.max(1, Math.round(Number(raw.severity) || 2))),
    summary: String(raw.summary || '').slice(0, 200),
    quote,
    reasoning: String(raw.reasoning || '').slice(0, 400),
    verification: verifyQuote(quote, interview.text),
  };
}

// ---------------------------------------------------------------- agent steps
async function extract({ hypothesis, interviews }) {
  if (!hypothesis || !Array.isArray(interviews) || !interviews.length) throw httpError(400, 'Hypothesis and at least one interview are required.');
  const list = interviews.map((iv, i) => ({ id: String(iv.id || `INT${i + 1}`), label: String(iv.label || `Interview ${i + 1}`).slice(0, 120), text: String(iv.text || '').slice(0, MAX_INTERVIEW_CHARS) }))
    .filter((iv) => iv.text.trim());
  const usage = newUsage();
  const results = await mapLimit(list, IS_LOCAL ? 1 : 2, async (iv) => {
    if (CFG.provider === 'mock') return mockExtract(iv);
    const user = `FOUNDER'S HYPOTHESIS:\n${hypothesis}\n\nINTERVIEW "${iv.label}":\n"""\n${iv.text}\n"""\n\nExtract the insights now. JSON only.`;
    const r = await chatJSON(EXTRACT_SYSTEM, user);
    addUsage(usage, r.usage);
    return r.json;
  });
  const insights = [], interviewer_flags = [];
  let n = 0;
  results.forEach((json, idx) => {
    const iv = list[idx];
    for (const raw of (Array.isArray(json?.insights) ? json.insights : []).filter((x) => x && typeof x === 'object')) {
      const ins = cleanInsight(raw, iv);
      if (!ins.quote && !ins.summary) continue;
      ins.id = `I${++n}`;
      insights.push(ins);
    }
    for (const f of (Array.isArray(json?.interviewer_flags) ? json.interviewer_flags : []).filter((x) => x && typeof x === 'object')) {
      const question = String(f.question || '').trim();
      if (!question) continue;
      // keep a flag only if the question really is in the interview
      const v = norm(iv.text).includes(norm(question)) || bestOverlap(norm(question), norm(iv.text)) >= 0.8;
      if (v) interviewer_flags.push({ interview_id: iv.id, interview_label: iv.label, question, issue: String(f.issue || 'leading'), why: String(f.why || '') });
    }
  });
  return { insights, interviewer_flags, usage, model: modelInfo() };
}

async function synthesize({ hypothesis, insights, interviews_total, rejected_count, interviewer_flags }) {
  const approved = (insights || []).filter((i) => i && i.id);
  if (!approved.length) throw httpError(400, 'Approve at least one insight before synthesis.');
  const usage = newUsage();
  const metrics = computeMetrics(approved, interviews_total, rejected_count, interviewer_flags);
  let json;
  if (CFG.provider === 'mock') json = mockSynthesize(approved, metrics);
  else {
    const compact = approved.map((i) => ({
      id: i.id, interview: i.interview_label, type: i.type, stance: i.stance, severity: i.severity,
      summary: i.summary, quote: i.quote, founder_note: i.human_note || undefined, added_by: i.source === 'human' ? 'founder' : undefined,
    }));
    const user = `FOUNDER'S HYPOTHESIS:\n${hypothesis}\n\nFACTS (computed by code, do not contradict): ${JSON.stringify(metrics)}\n\nAPPROVED INSIGHTS:\n${JSON.stringify(compact, null, 1)}\n\nWrite the synthesis now. JSON only.`;
    const r = await chatJSON(SYNTH_SYSTEM, user);
    addUsage(usage, r.usage);
    json = r.json;
  }
  return { synthesis: sanitizeSynthesis(json, approved, metrics), metrics, usage, model: modelInfo() };
}

function computeMetrics(approved, interviewsTotal, rejectedCount, flags) {
  const by = (k) => approved.reduce((m, i) => ((m[i[k]] = (m[i[k]] || 0) + 1), m), {});
  const interviewsWithEvidence = new Set(approved.map((i) => i.interview_id)).size;
  const supportsIv = new Set(approved.filter((i) => i.stance === 'supports').map((i) => i.interview_id)).size;
  const contradictsIv = new Set(approved.filter((i) => i.stance === 'contradicts').map((i) => i.interview_id)).size;
  const verified = approved.filter((i) => i.verification?.status === 'verified').length;
  const warnings = [];
  const total = Number(interviewsTotal) || interviewsWithEvidence;
  if (total < 5) warnings.push(`Small sample: ${total} interview(s). Treat any pattern as a lead, not a conclusion.`);
  if ((flags || []).length) warnings.push(`${flags.length} leading/hypothetical interviewer question(s) detected — answers to them are weaker evidence.`);
  if (!(by('type').willingness_to_pay)) warnings.push('No approved willingness-to-pay evidence.');
  if (approved.length && verified / approved.length < 0.8) warnings.push('Fewer than 80% of approved quotes were verified word-for-word against the source.');
  return {
    interviews_total: total,
    interviews_with_evidence: interviewsWithEvidence,
    approved_insights: approved.length,
    rejected_insights: Number(rejectedCount) || 0,
    by_type: by('type'),
    by_stance: by('stance'),
    interviews_supporting: supportsIv,
    interviews_contradicting: contradictsIv,
    verified_quotes: verified,
    warnings,
  };
}

/** Array of plain objects only: small models sometimes emit null entries or a string instead of a list. */
function objs(x) { return Array.isArray(x) ? x.filter((o) => o && typeof o === 'object') : []; }

function sanitizeSynthesis(json, approved, metrics) {
  const valid = new Map(approved.map((i) => [i.id, i]));
  const ids = (arr) => (Array.isArray(arr) ? arr.map(String).filter((x) => valid.has(x)) : []);
  const invented = new Set();
  const track = (arr) => { (Array.isArray(arr) ? arr : []).forEach((x) => { if (!valid.has(String(x))) invented.add(String(x)); }); };
  const themes = objs(json?.themes).map((t) => {
    track(t.insight_ids);
    const insight_ids = ids(t.insight_ids);
    const interviewCount = new Set(insight_ids.map((id) => valid.get(id).interview_id)).size;
    // strength is recomputed from real interview coverage, not trusted from the model
    const strength = interviewCount >= 3 ? 'strong' : interviewCount === 2 ? 'moderate' : 'weak';
    return { name: String(t.name || 'Theme'), summary: String(t.summary || ''), insight_ids, interview_count: interviewCount, strength, model_said: t.strength };
  }).filter((t) => t.insight_ids.length);
  const ev = (arr) => objs(arr).map((e) => { track(e.insight_ids); return { point: String(e.point || ''), insight_ids: ids(e.insight_ids) }; }).filter((e) => e.point);
  const a = (json?.assessment && typeof json.assessment === 'object') ? json.assessment : {};
  let confidence = ['low', 'medium', 'high'].includes(a.confidence) ? a.confidence : 'low';
  if (metrics.interviews_total < 5 && confidence === 'high') confidence = 'medium';
  return {
    themes,
    evidence_for: ev(json?.evidence_for),
    evidence_against: ev(json?.evidence_against),
    assessment: {
      leaning: ['supported', 'mixed', 'not_supported', 'insufficient_evidence'].includes(a.leaning) ? a.leaning : 'insufficient_evidence',
      confidence,
      reasoning: String(a.reasoning || ''),
      what_would_change_my_mind: String(a.what_would_change_my_mind || ''),
    },
    devils_advocate: String(json?.devils_advocate || ''),
    blind_spots: (Array.isArray(json?.blind_spots) ? json.blind_spots : []).filter(Boolean).map(String).slice(0, 8),
    next_questions: objs(json?.next_questions).map((q) => ({ question: String(q.question || ''), why: String(q.why || ''), tests: String(q.tests || '') })).filter((q) => q.question).slice(0, 8),
    invented_ids_removed: [...invented],
  };
}

// ---------------------------------------------------------------- offline mode (no AI, for zero-setup demos)
const KW = {
  objection: /\b(not really|wouldn'?t|too expensive|stopped|don'?t need|already)\b/i,
  willingness_to_pay: /(\bpay\b|€|£|\$|\beuros?\b|a month|per month)/i,
  pain: /\b(hate|nightmare|frustrat\w*|annoying|lose|lost|almost quit|hours?|late|forget|forgot|owed|waste\w*)\b/i,
  workaround: /\b(spreadsheet|sheet|excel|call|whatsapp|email|accountant|platform|template|timer|manually)\b/i,
};
function mockExtract(iv) {
  const { interviewee } = splitSpeakers(iv.text);
  const insights = [];
  for (const line of interviewee.split(/\n/)) {
    const content = line.replace(/^\s*[^:]{1,30}:\s*/, '');
    for (const sentence of content.split(/(?<=[.!?])\s+/)) {
      const s = sentence.trim();
      if (s.split(' ').length < 5) continue;
      const type = Object.keys(KW).find((k) => KW[k].test(s));
      if (!type) continue;
      insights.push({
        type, quote: s, summary: s.length > 90 ? s.slice(0, 87) + '…' : s,
        stance: type === 'objection' ? 'contradicts' : type === 'workaround' ? 'neutral' : 'supports',
        severity: type === 'pain' ? 3 : 2,
        reasoning: `Offline mode: matched "${type}" keywords. No AI judgement was applied.`,
      });
    }
  }
  const interviewer_flags = splitSpeakers(iv.text).interviewer.split('\n')
    .filter((q) => /\b(don'?t you|wouldn'?t you|would you|isn'?t it)\b/i.test(q))
    .map((q) => ({ question: q.trim(), issue: /would you/i.test(q) ? 'hypothetical' : 'leading', why: 'Offline mode: matched a leading/hypothetical phrasing pattern.' }));
  return { insights, interviewer_flags };
}
function mockSynthesize(approved, metrics) {
  const groups = {};
  for (const i of approved) (groups[i.type] = groups[i.type] || []).push(i.id);
  const lean = metrics.interviews_contradicting >= metrics.interviews_supporting ? 'mixed' : 'supported';
  return {
    themes: Object.entries(groups).map(([type, ids]) => ({ name: type.replace(/_/g, ' '), insight_ids: ids, summary: `All approved insights of type "${type}".` })),
    evidence_for: approved.filter((i) => i.stance === 'supports').map((i) => ({ point: i.summary, insight_ids: [i.id] })),
    evidence_against: approved.filter((i) => i.stance === 'contradicts').map((i) => ({ point: i.summary, insight_ids: [i.id] })),
    assessment: { leaning: lean, confidence: 'low', reasoning: `Offline mode: ${metrics.interviews_supporting} interview(s) contain supporting evidence and ${metrics.interviews_contradicting} contain contradicting evidence. This is a count, not an analysis.`, what_would_change_my_mind: 'Run with a real model for a reasoned assessment.' },
    devils_advocate: 'Offline mode cannot argue. Ask yourself: which of these quotes came from a leading question?',
    blind_spots: ['Offline mode does not detect blind spots.'],
    next_questions: [
      { question: 'Tell me about the last time this happened. What exactly did you do?', why: 'Past behaviour beats stated intent.', tests: 'pain' },
      { question: 'What have you already tried, and what did it cost you?', why: 'Existing spend is the best willingness-to-pay signal.', tests: 'willingness_to_pay' },
    ],
  };
}

// ---------------------------------------------------------------- HTTP server
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, modelInfo());
    if (req.method === 'POST' && url.pathname === '/api/extract') return send(res, 200, await extract(await readJSON(req)));
    if (req.method === 'POST' && url.pathname === '/api/synthesize') return send(res, 200, await synthesize(await readJSON(req)));
    if (req.method === 'GET' && url.pathname === '/sample.txt') {
      res.writeHead(200, { 'Content-Type': MIME['.txt'] });
      return res.end(fs.readFileSync(path.join(ROOT, 'samples', 'freelance-invoicing.txt')));
    }
    if (req.method === 'GET') return serveStatic(url.pathname, res);
    send(res, 404, { error: 'Not found' });
  } catch (err) {
    console.error('[error]', err.message);
    send(res, err.status || 500, { error: err.message });
  }
});

function serveStatic(p, res) {
  const pub = path.join(ROOT, 'public');
  const file = path.normalize(path.join(pub, p === '/' ? 'index.html' : decodeURIComponent(p)));
  if (!file.startsWith(pub)) return send(res, 403, { error: 'Forbidden' });
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

// Runs on slow local models can take many minutes: disable Node's default 5-minute request timeout.
server.requestTimeout = 0;
server.headersTimeout = 0;
server.timeout = 0;

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`\n  InterviewLens running at http://localhost:${PORT}`);
    console.log(`  Provider: ${CFG.provider} | Model: ${CFG.model} | ${CFG.plan}`);
    if (CFG.paid) console.log('  WARNING: this is a PAID API. Do not use it for the challenge entry, demo video or judging (Equal Access rule).');
    if (CFG.needsKey && !CFG.apiKey) console.log('  WARNING: LLM_API_KEY is not set — requests will fail. See README.');
    if (CFG.provider === 'mock') console.log('  Offline mode (no AI). Set LLM_PROVIDER=groq|openrouter|ollama in .env for the real agent.');
    console.log('');
  });
}
module.exports = { verifyQuote, parseJSONLoose, computeMetrics, sanitizeSynthesis, mockExtract, cleanInsight };

// ---------------------------------------------------------------- helpers
function modelInfo() { return { provider: CFG.provider, model: CFG.model, plan: CFG.plan, ready: !(CFG.needsKey && !CFG.apiKey), offline: CFG.provider === 'mock', paid: CFG.paid }; }
function newUsage() { return { calls: 0, prompt_tokens: 0, completion_tokens: 0, estimated: false, ms: 0 }; }
function addUsage(u, x) { u.calls += x.calls; u.prompt_tokens += x.prompt_tokens; u.completion_tokens += x.completion_tokens; u.estimated = u.estimated || x.estimated; u.ms += x.ms; }
function estimateTokens(s) { return Math.ceil(String(s).length / 4); }
function round2(x) { return Math.round(x * 100) / 100; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function httpError(status, msg) { const e = new Error(msg); e.status = status; return e; }
function send(res, status, obj) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); }
function readJSON(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 2e6) { reject(httpError(413, 'Payload too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(httpError(400, 'Invalid JSON')); } });
    req.on('error', reject);
  });
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  });
  await Promise.all(workers);
  return out;
}
function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
