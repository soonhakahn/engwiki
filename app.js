"use strict";
// EngWiki 웹앱. 아이폰 앱(apps/EngWiki)과 같은 학습 자료와 녹음을 씁니다.
// 학습 기록은 이 브라우저(홈 화면 앱이면 그 앱)의 localStorage에만 저장됩니다.

const STORE = "engwiki-web-state-v1";
const RATES = [0.65, 0.8, 0.95, 1.1];
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let wiki = null, clips = {};
const ui = { tab: "study", search: "", rule: null, source: null, status: null, open: new Set(), revealed: new Set(), quizMode: "quiz", quiz: null, flash: 0, flipped: false };

// ---------- 저장 ----------
function defaults() { return { mastered: {}, bookmarked: {}, hideMeaning: false, hideKoPron: false, showAnnotation: true, accent: "en-US", rate: 0.95 }; }
function load() {
  try {
    const raw = localStorage.getItem(STORE);
    return raw ? sanitize(JSON.parse(raw)) : defaults();
  } catch { return defaults(); }
}
function sanitize(o) {
  const d = defaults(), out = { ...d };
  if (!o || typeof o !== "object") return d;
  for (const k of ["mastered", "bookmarked"]) {
    out[k] = {};
    if (o[k] && typeof o[k] === "object") for (const [id, v] of Object.entries(o[k])) if (v === true) out[k][String(id)] = true;
  }
  for (const k of ["hideMeaning", "hideKoPron", "showAnnotation"]) if (typeof o[k] === "boolean") out[k] = o[k];
  if (o.accent === "en-US" || o.accent === "en-GB") out.accent = o.accent;
  if (RATES.includes(o.rate)) out.rate = o.rate;
  return out;
}
let state = load();
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch { toast("기록을 저장하지 못했습니다. 저장 공간을 확인해 주세요."); }
}
function setState(edit) { edit(state); save(); render(); }

// ---------- 표기 ----------
function tokens(s, marks) {
  const out = []; let strong = false, code = false, run = "";
  const flush = () => { if (run) { out.push({ t: run, k: code ? "code" : strong ? "strong" : "plain" }); run = ""; } };
  const c = Array.from(String(s ?? ""));
  for (let i = 0; i < c.length; i++) {
    if (c[i] === "*" && c[i + 1] === "*") { flush(); strong = !strong; i++; continue; }
    if (c[i] === "`") { flush(); code = !code; continue; }
    if (marks && (c[i] === "‿" || c[i] === "·")) { flush(); out.push({ t: c[i], k: c[i] === "‿" ? "link" : "stop" }); continue; }
    run += c[i];
  }
  flush();
  return out;
}
function sound(s, annotated, plain) {
  if (!annotated) {
    if (plain) return esc(plain);
    return esc(tokens(s, true).map((x) => (x.k === "link" || x.k === "stop" ? " " : x.t)).join("").split(/\s+/).join(" ").trim());
  }
  return tokens(s, true).map((x) => x.k === "strong" ? `<b class="stress">${esc(x.t)}</b>`
    : x.k === "code" ? `<code>${esc(x.t)}</code>`
    : x.k === "link" ? `<span class="mark-link" aria-hidden="true">‿</span>`
    : x.k === "stop" ? `<span class="mark-stop" aria-hidden="true">·</span>` : esc(x.t)).join("");
}
function prose(s) { return tokens(s, false).map((x) => x.k === "strong" ? `<b>${esc(x.t)}</b>` : x.k === "code" ? `<code>${esc(x.t)}</code>` : esc(x.t)).join(""); }
const searchKey = (s) => String(s ?? "").toLowerCase().replace(/[*`‿·ˌˈ .,!?]/g, "");

// ---------- 링크 ----------
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
const slug = (w) => String(w).toLowerCase().split(/[^a-z']+/).filter(Boolean).join("-");
const youglish = (q, acc) => `https://youglish.com/pronounce/${enc(String(q).replace(/^[ .!?]+|[ .!?]+$/g, ""))}/english/${acc === "en-US" ? "us" : "uk"}`;
const cambridge = (w) => `https://dictionary.cambridge.org/dictionary/english/${enc(slug(w))}`;
const mw = (w) => `https://www.merriam-webster.com/dictionary/${enc(slug(w).replace(/-/g, " "))}`;
function webURL(s) {
  try { const u = new URL(String(s).trim()); return (u.protocol === "https:" || u.protocol === "http:") && u.hostname.includes(".") ? u.href : null; }
  catch { return null; }
}
const out = (label, href) => href ? `<a class="btn link" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>` : "";
function guessHeadword(sentence) {
  const small = new Set(["could", "would", "should", "these", "those", "there", "their", "about", "with", "that", "this", "your", "have"]);
  const words = String(sentence).toLowerCase().split(/[^a-z']+/).filter(Boolean);
  let best = ""; for (const w of words) if (!small.has(w) && w.length > best.length) best = w;
  return best || words[0] || "english";
}
const dictWord = (e) => e.dictUrlWord || e.headword || guessHeadword(e.english);
const verificationLabel = (v) => ({ verbatim: "원문 자막", snippet: "영상 발췌", user: "직접 추가" }[v] || "영상 키워드 확장");
const rule = (id) => wiki.phonetics.find((p) => p.id === id);
const source = (id) => wiki.sources.find((s) => s.id === id);
const expression = (id) => wiki.expressions.find((e) => e.id === id);

// ---------- 소리 ----------
// 앱과 같은 녹음을 먼저 재생하고, 없으면 브라우저 음성으로 읽습니다.
const speaker = {
  audio: null, text: null, turn: 0, turns: 1, yourTurn: false, timer: null, started: 0, rate: 1, slowFile: false, usingClip: false,
  clip(text, slow) {
    const key = `${state.accent === "en-US" ? "us" : "uk"}${slow ? "-slow" : ""}|${String(text).trim()}`;
    return clips[key] ? "audio/" + clips[key] : null;
  },
  speak(text, rate, times = 1) {
    this.stop();
    if (!this.audio) { this.audio = new Audio(); this.audio.preload = "auto"; this.audio.addEventListener("ended", () => this.ended()); this.audio.addEventListener("error", () => this.fallbackNow()); }
    this.text = text; this.turn = 0; this.turns = times; this.rate = rate;
    this.next();
  },
  next() {
    if (this.text == null) return;
    this.turn++; this.yourTurn = false; this.started = Date.now();
    const slowSrc = this.rate <= 0.7 ? this.clip(this.text, true) : null;
    const src = slowSrc || this.clip(this.text, false);
    this.usingClip = !!src;
    if (src) {
      const a = this.audio, r = slowSrc ? 1 : Math.min(Math.max(this.rate, 0.5), 2);
      if (!a.src.endsWith(src)) a.src = src;
      a.defaultPlaybackRate = r; a.playbackRate = r; a.preservesPitch = true;
      try { a.currentTime = 0; } catch {}
      const p = a.play();
      if (p && p.catch) p.catch(() => this.fallbackNow());
    } else this.synth();
    updateSpeech();
  },
  fallbackNow() { if (this.text != null && this.usingClip) { this.usingClip = false; this.synth(); } },
  synth() {
    if (!("speechSynthesis" in window)) { toast("이 브라우저는 음성 재생을 지원하지 않습니다."); this.finish(); return; }
    const u = new SpeechSynthesisUtterance(this.text);
    u.lang = state.accent; u.rate = this.rate;
    const v = pickVoice(state.accent); if (v) u.voice = v;
    u.onend = () => this.ended(); u.onerror = () => this.finish();
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  },
  ended() {
    if (this.text == null) return;
    if (this.turn >= this.turns) return this.finish();
    // 섀도잉: 문장이 걸린 시간만큼 비워 두어 따라 말할 수 있게 합니다.
    this.yourTurn = true; updateSpeech();
    const gap = Math.max(650, Date.now() - this.started + 400);
    this.timer = setTimeout(() => this.next(), gap);
  },
  stop() {
    clearTimeout(this.timer); this.timer = null;
    if (this.audio) this.audio.pause();
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    this.finish();
  },
  finish() { const had = this.text != null; this.text = null; this.turn = 0; this.turns = 1; this.yourTurn = false; if (had) updateSpeech(); },
  playing(t) { return this.text === t; },
};
function pickVoice(lang) {
  if (!("speechSynthesis" in window)) return null;
  const norm = (l) => String(l).replace("_", "-").toLowerCase();
  const all = speechSynthesis.getVoices().filter((v) => norm(v.lang) === lang.toLowerCase());
  const good = all.find((v) => /premium|enhanced|neural|natural/i.test(v.name));
  return good || all.find((v) => v.localService) || all[0] || null;
}
if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = () => {};

function speakBtn(text, label = "듣기", id = "speak") {
  const on = speaker.playing(text) && speaker.turns === 1;
  return `<button class="btn primary" data-act="speak" data-text="${esc(text)}" data-testid="${id}">${on ? "■ 멈추기" : "▶ " + esc(label)}</button>`;
}
function updateSpeech() {
  // 화면 전체를 다시 그리지 않고 재생 단추와 섀도잉 문구만 바꿉니다.
  document.querySelectorAll('[data-act="speak"]').forEach((b) => {
    const on = speaker.playing(b.dataset.text) && speaker.turns === 1;
    b.textContent = on ? "■ 멈추기" : "▶ " + (b.dataset.label || "듣기");
  });
  document.querySelectorAll("[data-shadow-for]").forEach((el) => {
    const mine = speaker.playing(el.dataset.shadowFor) && speaker.turns > 1;
    el.hidden = !mine;
    if (mine) { el.textContent = `${speaker.turn}/${speaker.turns} ` + (speaker.yourTurn ? "지금 따라 말해 보세요" : "듣는 중"); el.classList.toggle("you", speaker.yourTurn); }
  });
}

// ---------- 알림·시트 ----------
let toastTimer;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function sheet(html) {
  const d = $("#sheet"); d.innerHTML = html + `<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-act="close-sheet" data-testid="close-sheet">닫기</button></div>`;
  if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
}
function closeSheet() { const d = $("#sheet"); if (d.open) (d.close ? d.close() : d.removeAttribute("open")); }

// ---------- 학습 카드 ----------
function visible() {
  const key = searchKey(ui.search);
  return wiki.expressions.filter((e) => {
    if (ui.source && e.sourceId !== ui.source) return false;
    if (ui.rule && !(e.phoneticRules || []).includes(ui.rule)) return false;
    if (ui.status === "bookmarked" && !state.bookmarked[e.id]) return false;
    if (ui.status === "done" && !state.mastered[e.id]) return false;
    if (ui.status === "todo" && state.mastered[e.id]) return false;
    if (!key) return true;
    const s = source(e.sourceId) || {};
    const hay = [e.english, e.meaning, e.nuance, e.ipaUs, e.ipaUk, e.koreanNatural, e.koreanSlow, e.category, ...(e.tags || []),
      ...(e.words || []).flatMap((w) => [w.ipa, w.ko]), ...(e.connected || []).flatMap((c) => [c.ipa, c.ko]), s.title, s.author,
      ...(e.phoneticRules || []).map((r) => rule(r)?.title || r)].map(searchKey).join("\n");
    return hay.includes(key);
  });
}
function concealed(active, key, name, html) {
  if (!active) return html;
  if (ui.revealed.has(key)) return `<div data-act="conceal" data-key="${esc(key)}">${html}</div>`;
  return `<div class="concealed" role="button" tabindex="0" aria-label="가려진 ${esc(name)}, 누르면 보입니다" data-act="reveal" data-key="${esc(key)}"><span aria-hidden="true">${html}</span></div>`;
}
function card(e) {
  const done = !!state.mastered[e.id], marked = !!state.bookmarked[e.id], ann = state.showAnnotation;
  const words = e.words || [], conn = e.connected || [];
  const related = (e.relatedExpressions || []).map(expression).filter(Boolean);
  return `<article class="card" id="card-${esc(e.id)}" data-testid="card-${esc(e.id)}">
  <div class="spread">
    <div><div class="tiny" style="font-weight:600;color:var(${e.verification === "user" ? "--linking" : "--done"})">${esc(verificationLabel(e.verification))}</div>
      <div class="tiny muted">${esc(e.category)}</div></div>
    <div class="row">
      <button class="icon-btn ${marked ? "on" : ""}" data-act="bookmark" data-id="${esc(e.id)}" aria-pressed="${marked}" aria-label="${marked ? "북마크 해제" : "북마크"}" data-testid="bookmark">${marked ? "★" : "☆"}</button>
      <button class="check ${done ? "on" : ""}" data-act="master" data-id="${esc(e.id)}" aria-pressed="${done}" data-testid="mastered">${done ? "✔ 완료" : "○ 완료 표시"}</button>
    </div>
  </div>
  <div class="sentence" lang="en" aria-label="${esc(e.english)}">${sound(e.displayAnnotated || e.english, ann, e.english)}</div>
  ${concealed(state.hideMeaning, "m-" + e.id, "뜻", `<div>${esc(e.meaning)}</div>`)}
  <div class="inset">
    ${e.koreanNatural ? concealed(state.hideKoPron, "k-" + e.id, "한글 발음", `<div class="ko-pron">${sound(e.koreanNatural, ann)}</div>${e.koreanSlow ? `<div class="tiny muted">느린 원형: ${esc(e.koreanSlow)}</div>` : ""}`)
      : `<div class="small muted">한글 발음은 아직 없습니다.</div>`}
    ${e.ipaUs ? `<div class="small"><b class="muted tiny">US</b> <span class="ipa">${esc(e.ipaUs)}</span></div>` : ""}
    ${e.ipaUk ? `<div class="small"><b class="muted tiny">UK</b> <span class="ipa">${esc(e.ipaUk)}</span></div>` : ""}
    ${e.corePattern ? `<div class="tiny muted">패턴: ${esc(e.corePattern)}</div>` : ""}
  </div>
  <div class="flow">
    ${speakBtn(e.english)}
    <button class="btn" data-act="slow" data-text="${esc(e.english)}" data-testid="slow">느리게</button>
    <button class="btn" data-act="shadow" data-text="${esc(e.english)}" data-testid="shadow">3회 섀도잉</button>
  </div>
  <p class="shadow-status" data-shadow-for="${esc(e.english)}" hidden data-testid="shadow-status"></p>
  <div class="flow" style="margin-top:10px">
    ${out("YouGlish US", youglish(e.youglishPhrase || e.english, "en-US"))}${out("YouGlish UK", youglish(e.youglishPhrase || e.english, "en-GB"))}
    ${out("Cambridge", cambridge(dictWord(e)))}${out("M-W", mw(dictWord(e)))}
  </div>
  ${words.length || conn.length || e.nuance ? `<details ${ui.open.has(e.id) ? "open" : ""} data-id="${esc(e.id)}" style="margin-top:10px">
    <summary>${words.length ? `단어별 강세와 연음 분해 (${words.length}단어, ${conn.length}포인트)` : "메모"}</summary>
    ${words.length ? `<p class="tiny muted">단어를 누르면 그 단어만 듣고 자세히 볼 수 있습니다.</p><div class="flow">${words.map((w, i) =>
      `<button class="word ${w.stress ? "strong" : ""}" data-act="word" data-id="${esc(e.id)}" data-i="${i}" data-testid="word"><span class="w" lang="en">${esc(w.text)}</span><span class="i ipa">${esc(w.ipa)}</span><span class="k">${esc(w.ko)}</span></button>`).join("")}</div>` : ""}
    ${conn.map((c) => `<div class="inset"><div class="row"><b lang="en">${esc(c.span)}</b><b style="color:var(--linking)">→ ${esc(c.ko)}</b></div>
      <div class="tiny muted ipa">${esc(c.ipa)}</div><div class="small">${esc(c.tip)}</div>
      ${rule(c.ruleId) ? `<button class="btn chip small" data-act="rule-detail" data-id="${esc(c.ruleId)}">${esc(rule(c.ruleId).shortLabel || rule(c.ruleId).title)}</button>` : ""}</div>`).join("")}
    ${e.nuance ? `<h3 style="margin-top:12px">뉘앙스와 팁</h3><div class="small muted">${prose(e.nuance)}</div>` : ""}
    ${related.length ? `<h3 style="margin-top:12px">연관 표현</h3><div class="flow">${related.map((r) => `<button class="btn chip small" data-act="jump" data-id="${esc(r.id)}" lang="en">${esc(r.english)}</button>`).join("")}</div>` : ""}
  </details>` : ""}
</article>`;
}
function studyView() {
  const list = visible(), total = wiki.expressions.length, doneN = wiki.expressions.filter((e) => state.mastered[e.id]).length;
  const chip = (on, act, label, attrs = "") => `<button class="btn ${on ? "on" : "chip"}" data-act="${act}" ${attrs} aria-pressed="${on}">${label}</button>`;
  const summary = [ui.source && `출처: ${source(ui.source)?.title || ui.source}`, ui.rule && `규칙: ${rule(ui.rule)?.shortLabel || ui.rule}`,
    ui.status && `상태: ${{ todo: "학습중", done: "완료", bookmarked: "북마크" }[ui.status]}`, ui.search.trim() && `검색: “${ui.search.trim()}”`].filter(Boolean).join(" · ");
  return `<div class="spread"><h1>EngWiki</h1><button class="icon-btn" data-act="legend" aria-label="표기 범례">ⓘ</button></div>
  <input class="search" type="search" id="search" placeholder="영어, 한글 발음, IPA, 뜻, 규칙" value="${esc(ui.search)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="검색" data-testid="search">
  <div class="progress" data-testid="progress" aria-label="전체 ${total}문장 중 ${doneN}문장 완료"><b>${doneN}</b><span>/ ${total} 문장 완료</span><span class="muted small" style="margin-left:auto">자료 ${wiki.sources.length} · 규칙 ${wiki.phonetics.length}</span></div>
  <div class="bar"><span style="width:${total ? (doneN / total) * 100 : 0}%"></span></div>
  <div class="scroller">${chip(state.hideMeaning, "toggle", "뜻 가리기", 'data-key="hideMeaning" data-testid="hide-meaning"')}${chip(state.hideKoPron, "toggle", "한글 발음 가리기", 'data-key="hideKoPron" data-testid="hide-ko"')}${chip(state.showAnnotation, "toggle", "강세·연음 표시", 'data-key="showAnnotation"')}</div>
  <div class="spread" style="margin:4px 0 8px">
    <div class="seg" role="group" aria-label="억양"><button data-act="accent" data-v="en-US" aria-pressed="${state.accent === "en-US"}" data-testid="accent-us">US</button><button data-act="accent" data-v="en-GB" aria-pressed="${state.accent === "en-GB"}" data-testid="accent-uk">UK</button></div>
    <label class="row small muted">속도 <select class="rate" data-act="rate" aria-label="속도">${RATES.map((r) => `<option value="${r}" ${r === state.rate ? "selected" : ""}>${r.toFixed(2).replace(/0$/, "")}×</option>`).join("")}</select></label>
  </div>
  <div class="scroller">${chip(!ui.status && !ui.rule, "status", `전체 ${total}`, 'data-v=""')}${chip(ui.status === "todo", "status", "학습중", 'data-v="todo"')}${chip(ui.status === "done", "status", "완료", 'data-v="done"')}${chip(ui.status === "bookmarked", "status", "북마크", 'data-v="bookmarked"')}
    ${wiki.phonetics.map((p) => chip(ui.rule === p.id, "rule", `${esc(p.shortLabel || p.title)} ${wiki.expressions.filter((e) => (e.phoneticRules || []).includes(p.id)).length}`, `data-v="${esc(p.id)}"`)).join("")}</div>
  <div id="list">${listHTML(list, summary)}</div>`;
}
function listHTML(list, summary) {
  return (summary ? `<div class="spread small muted" style="margin:6px 0 10px"><span>${esc(summary)}</span><button class="btn chip small" data-act="clear" style="color:var(--stress)">필터 해제</button></div>` : "")
    + (list.length ? list.map(card).join("") : `<div class="card muted">맞는 문장이 없습니다. 검색어나 필터를 바꿔 보세요.</div>`);
}

// ---------- 원본 자료·발음 위키 ----------
function sourcesView() {
  return `<h1>원본 자료</h1>` + wiki.sources.map((s) => {
    const page = webURL(s.url), thumb = webURL(s.thumbnailUrl);
    const n = wiki.expressions.filter((e) => e.sourceId === s.id).length;
    return `<article class="card">
    ${thumb && page ? `<a href="${esc(page)}" target="_blank" rel="noopener noreferrer"><img class="thumb" src="${esc(thumb)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"></a>` : ""}
    <div class="spread small" style="margin-top:10px"><span><b style="color:var(--stress)">${s.type === "youtube" ? "YouTube" : esc(s.type)}</b> <span class="muted">${esc(s.ingestionStatus === "partial" ? "부분 발췌 + 확장" : s.ingestionStatus)}</span></span><span class="muted">${esc(s.publishedAt)}</span></div>
    <h2 style="margin-top:6px">${esc(s.title)}</h2>
    ${s.author ? `<div class="small muted">작성: ${esc(s.author)}</div>` : ""}
    <p>${prose(s.summary)}</p>
    ${(s.coreTakeaways || []).length ? `<ul>${s.coreTakeaways.map((t) => `<li>${prose(t)}</li>`).join("")}</ul>` : ""}
    ${s.ingestionNote ? `<div class="inset tiny muted">${prose(s.ingestionNote)}</div>` : ""}
    <div class="flow">${page ? out("원문 열기", page) : ""}<button class="btn primary" data-act="show-source" data-id="${esc(s.id)}">카드 ${n}개 보기</button></div>
  </article>`;
  }).join("");
}
function ruleCard(p) {
  const n = wiki.expressions.filter((e) => (e.phoneticRules || []).includes(p.id)).length;
  return `<article class="card" id="rule-${esc(p.id)}">
    <div class="spread"><div><div class="tiny muted">${esc(p.category)}</div><h2>${esc(p.title)}</h2></div><b style="color:var(--stress);font-size:28px" aria-hidden="true">${esc(p.symbol)}</b></div>
    ${p.ipaExample ? `<div class="muted ipa">${esc(p.ipaExample)}</div>` : ""}
    <p>${prose(p.summary)}</p>
    ${p.koreanMistake || p.contrastPair ? `<div class="inset">${p.koreanMistake ? `<div class="small" style="color:var(--stress);font-weight:600">흔한 실수</div><div class="small">${prose(p.koreanMistake)}</div>` : ""}
      ${p.contrastPair ? `<div class="small" style="color:var(--done);font-weight:600;margin-top:8px">대조</div><div class="small">${prose(p.contrastPair)}</div>` : ""}</div>` : ""}
    ${p.mouthTip ? `<details><summary>조음 팁</summary><div class="small">${prose(p.mouthTip)}</div></details>` : ""}
    <div class="flow" style="margin-top:8px"><button class="btn primary" data-act="show-rule" data-id="${esc(p.id)}">카드 ${n}개 보기</button>
      ${p.youglishQuery ? out("YouGlish US", youglish(p.youglishQuery, "en-US")) + out("YouGlish UK", youglish(p.youglishQuery, "en-GB")) : ""}
      ${p.dictWord ? out("Cambridge", cambridge(p.dictWord)) : ""}</div>
  </article>`;
}
const rulesView = () => `<h1>발음 위키</h1>` + wiki.phonetics.map(ruleCard).join("");

// ---------- 퀴즈 ----------
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function questions() {
  const seen = new Set(), outQ = [];
  for (const e of wiki.expressions) for (const c of e.connected || []) {
    const ans = rule(c.ruleId); if (!ans) continue;
    const key = c.span.toLowerCase() + "|" + c.ruleId; if (seen.has(key)) continue; seen.add(key);
    const also = new Set([...(e.phoneticRules || []), ...(e.connected || []).map((x) => x.ruleId)]);
    const wrong = shuffle(wiki.phonetics.filter((p) => !also.has(p.id) && p.id !== ans.id)).slice(0, 3);
    if (!wrong.length) continue;
    outQ.push({ id: key, english: e.english, prompt: `“${e.english}”에서 「${c.span} → ${c.ko}」 구간에 적용된 핵심 발음 현상은?`, ipa: c.ipa,
      choices: shuffle([ans, ...wrong]).map((p) => ({ id: p.id, label: `${p.title} · ${p.symbol}` })), answer: ans.id, explanation: c.tip });
  }
  return shuffle(outQ);
}
const newRound = (qs) => ({ qs, i: 0, score: 0, picked: null, missed: [] });
function quizView() {
  const seg = `<div class="seg" role="group" aria-label="퀴즈 종류" style="display:flex;margin-bottom:14px"><button style="flex:1" data-act="quiz-mode" data-v="quiz" aria-pressed="${ui.quizMode === "quiz"}">발음 규칙 퀴즈</button><button style="flex:1" data-act="quiz-mode" data-v="flash" aria-pressed="${ui.quizMode === "flash"}" data-testid="flash-mode">회상 플래시카드</button></div>`;
  return `<h1>퀴즈</h1>${seg}${ui.quizMode === "quiz" ? quizBody() : flashBody()}`;
}
function quizBody() {
  if (!ui.quiz) ui.quiz = newRound(questions());
  const r = ui.quiz;
  if (!r.qs.length) return `<div class="card muted">문제를 만들 수 있는 연음 포인트가 없습니다.</div>`;
  if (r.i >= r.qs.length) return `<div class="card"><h2 data-testid="quiz-result">${r.qs.length}문제 중 ${r.score}개를 맞히셨습니다</h2>
    ${r.missed.length ? `<h3>다시 볼 구간</h3>${r.missed.map((q) => `<div class="inset"><div class="small" style="font-weight:600" lang="en">${esc(q.english)}</div><div class="tiny muted">${esc(rule(q.answer)?.title)}: ${esc(q.explanation)}</div></div>`).join("")}
      <button class="btn primary" style="width:100%;margin-top:8px" data-act="quiz-missed">틀린 문제만 다시 풀기</button>` : ""}
    <button class="btn" style="width:100%;margin-top:8px" data-act="quiz-restart">처음부터 새로 풀기</button></div>`;
  const q = r.qs[r.i], answered = r.picked != null;
  return `<div class="card"><div class="spread small muted"><span>문제 ${r.i + 1} / ${r.qs.length}</span><span>점수 ${r.score}</span></div>
    <h2 style="margin-top:8px">${esc(q.prompt)}</h2><div class="muted ipa">${esc(q.ipa)}</div>
    <div style="margin:10px 0">${speakBtn(q.english, "문장 듣기", "quiz-speak")}</div>
    ${q.choices.map((c) => `<button class="choice ${answered && c.id === q.answer ? "right" : answered && c.id === r.picked ? "wrong" : ""}" data-act="quiz-pick" data-v="${esc(c.id)}" ${answered ? "disabled" : ""} data-testid="quiz-choice">${esc(c.label)}${answered && c.id === q.answer ? " ✓" : ""}</button>`).join("")}
    ${answered ? `<div class="inset small"><b style="color:var(${r.picked === q.answer ? "--done" : "--stress"})">${r.picked === q.answer ? "정답입니다" : "아쉽습니다"}</b> ${esc(q.explanation)}</div>
      <button class="btn primary" style="width:100%" data-act="quiz-next" data-testid="quiz-next">${r.i + 1 < r.qs.length ? "다음 문제" : "결과 보기"}</button>` : ""}</div>`;
}
function flashBody() {
  const all = wiki.expressions, i = ui.flash % Math.max(all.length, 1), e = all[i];
  if (!e) return "";
  const done = !!state.mastered[e.id];
  return `<div class="card" style="text-align:center"><div class="spread small muted"><span>${i + 1} / ${all.length}</span><span>${esc(e.category)}</span></div>
    <h2 style="margin:14px 0">${esc(e.meaning)}</h2>
    ${ui.flipped ? `<hr style="border:0;border-top:1px solid var(--line)"><div class="sentence" lang="en" data-testid="flash-answer">${sound(e.displayAnnotated || e.english, state.showAnnotation, e.english)}</div>
      ${e.koreanNatural ? `<div class="ko-pron">${sound(e.koreanNatural, state.showAnnotation)}</div>` : ""}
      ${e.ipaUs ? `<div class="small muted ipa">${esc(e.ipaUs)}</div>` : ""}
      <div class="flow" style="justify-content:center;margin:10px 0">${speakBtn(e.english)}${out("YouGlish", youglish(e.youglishPhrase || e.english, state.accent))}</div>
      <button class="check ${done ? "on" : ""}" data-act="master" data-id="${esc(e.id)}">${done ? "✔ 완료 해제" : "○ 완료 표시"}</button>`
      : `<p class="small muted">영어 문장과 연음 발음을 소리 내어 먼저 말해 보세요.</p>`}
    <div class="row" style="margin-top:12px"><button class="icon-btn" style="color:var(--stress)" data-act="flash-move" data-v="-1" aria-label="이전">‹</button>
      <button class="btn primary" style="flex:1" data-act="flash-flip" data-testid="flash-flip">${ui.flipped ? "정답 숨기기" : "정답 확인"}</button>
      <button class="icon-btn" style="color:var(--stress)" data-act="flash-move" data-v="1" aria-label="다음" data-testid="flash-next">›</button></div></div>`;
}

// ---------- 백업·정보 ----------
function moreView() {
  return `<h1>백업</h1>
  <section class="card"><h2>학습 기록</h2>
    <p class="small muted">완료·북마크·설정은 이 기기의 이 앱 안에만 저장됩니다. Safari에서 쓰던 기록과 홈 화면에 추가한 앱의 기록은 서로 따로입니다. 기기를 바꾸거나 앱을 지우기 전에 백업을 받아 두세요.</p>
    <div class="flow"><button class="btn primary" data-act="export" data-testid="export-json">JSON 백업</button>
      <label class="btn" style="display:inline-flex;align-items:center">JSON 가져오기<input type="file" accept="application/json,.json" data-act="import-file" class="sr" data-testid="import-file"></label></div>
  </section>
  <section class="card"><h2>표기 읽는 법</h2>${legendHTML()}</section>
  <section class="card"><h2>업데이트 로그</h2>${(wiki.logs || []).map((l) => `<div style="margin-bottom:12px"><div class="tiny"><b style="color:var(--stress)">${esc(l.action)}</b> <span class="muted">${esc(l.date)}</span></div><div class="small" style="font-weight:600">${esc(l.title)}</div><div class="tiny muted">${prose(l.detail)}</div></div>`).join("")}</section>
  <p class="tiny muted">${esc(wiki.meta?.title)} · 자료 ${esc(wiki.meta?.version)} (${esc(wiki.meta?.updatedAt)}) · 녹음 ${Object.keys(clips).length}개</p>`;
}
function legendHTML() {
  const row = (m, t) => `<div class="row" style="align-items:baseline;margin:6px 0"><span style="width:84px;font-size:20px">${m}</span><span class="small">${t}</span></div>`;
  return row(sound("**굵은 밑줄**", true), "강세 음절입니다. 높고 길고 또렷하게 읽습니다.") + row(sound("‿", true), "연음입니다. 앞 단어의 끝소리와 다음 소리를 이어 읽습니다.")
    + row(sound("·", true), "스톱 T, 무파열음입니다. ‘트’로 터뜨리지 않고 막고 멈춥니다.") + row(`<b style="color:var(--done)">ɾ</b>`, "플랩 T입니다. 모음 사이의 t와 d를 가벼운 ‘ㄹ’처럼 스칩니다.")
    + row("/ə/", "슈와, 약형입니다. 힘을 뺀 짧은 ‘어’ 소리입니다.") + `<p class="tiny muted">카드의 단어 칩을 누르면 그 단어만 듣고 사전 정보를 볼 수 있습니다.</p>`;
}
async function exportBackup() {
  const today = new Date().toLocaleDateString("sv-SE");
  // 아이폰 앱의 "JSON 가져오기"도 읽을 수 있게 progress 모양으로 씁니다.
  const { mastered, bookmarked, ...settings } = state;
  const body = JSON.stringify({ meta: wiki.meta, exportedAt: new Date().toISOString(), progress: { mastered, bookmarked }, webSettings: settings }, null, 2);
  const name = `engwiki-backup-${today}.json`;
  const file = typeof File === "function" ? new File([body], name, { type: "application/json" }) : null;
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body], { type: "application/json" })); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast("백업 파일을 만들었습니다.");
}
function importBackup(text) {
  let o; try { o = JSON.parse(text); } catch { toast("JSON을 읽지 못했습니다."); return; }
  // 웹 백업과 아이폰 앱 백업(둘 다 progress) 모두 받습니다.
  const src = o && typeof o === "object" ? (o.progress || o.user || o.state || o) : null;
  if (!src || !(src.mastered || src.bookmarked)) { toast("학습 기록이 들어 있는 백업 파일이 아닙니다."); return; }
  const next = sanitize(src), known = new Set(wiki.expressions.map((e) => e.id));
  for (const k of ["mastered", "bookmarked"]) for (const id of Object.keys(next[k])) if (!known.has(id)) delete next[k][id];
  // 지금 기록과 합칩니다. 지우지 않습니다.
  setState((s) => { Object.assign(s.mastered, next.mastered); Object.assign(s.bookmarked, next.bookmarked); });
  toast(`가져왔습니다: 완료 ${Object.keys(next.mastered).length}개, 북마크 ${Object.keys(next.bookmarked).length}개`);
}

// ---------- 그리기와 입력 ----------
function render() {
  const v = $("#view"), y = window.scrollY;
  v.innerHTML = ui.tab === "study" ? studyView() : ui.tab === "sources" ? sourcesView() : ui.tab === "rules" ? rulesView() : ui.tab === "quiz" ? quizView() : moreView();
  document.querySelectorAll(".tabbar button").forEach((b) => {
    if (b.dataset.tab === ui.tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  window.scrollTo(0, y);
  updateSpeech();
}
function go(tab) { speaker.stop(); ui.tab = tab; render(); window.scrollTo(0, 0); }
function showCards(f) { ui.search = ""; ui.rule = f.rule || null; ui.source = f.source || null; ui.status = null; closeSheet(); go("study"); }

document.addEventListener("click", (ev) => {
  const t = ev.target.closest("[data-act], .tabbar button");
  if (!t) return;
  if (t.dataset.tab) return go(t.dataset.tab);
  const act = t.dataset.act, id = t.dataset.id;
  switch (act) {
    case "speak": return speaker.playing(t.dataset.text) && speaker.turns === 1 ? speaker.stop() : speaker.speak(t.dataset.text, state.rate);
    case "slow": return speaker.speak(t.dataset.text, 0.65);
    case "shadow": return speaker.speak(t.dataset.text, state.rate, 3);
    case "bookmark": return setState((s) => { s.bookmarked[id] ? delete s.bookmarked[id] : (s.bookmarked[id] = true); });
    case "master": { const was = !!state.mastered[id]; setState((s) => { was ? delete s.mastered[id] : (s.mastered[id] = true); }); return toast(was ? "학습중으로 되돌렸습니다." : "학습 완료로 표시했습니다."); }
    case "toggle": return setState((s) => { s[t.dataset.key] = !s[t.dataset.key]; ui.revealed.clear(); });
    case "accent": return setState((s) => { s.accent = t.dataset.v; });
    case "status": ui.status = t.dataset.v || null; if (!t.dataset.v) ui.rule = null; return render();
    case "rule": ui.rule = ui.rule === t.dataset.v ? null : t.dataset.v; return render();
    case "clear": ui.search = ""; ui.rule = ui.source = ui.status = null; return render();
    case "reveal": ui.revealed.add(t.dataset.key); return render();
    case "conceal": ui.revealed.delete(t.dataset.key); return render();
    case "word": {
      const e = expression(id), w = e.words[+t.dataset.i];
      speaker.speak(w.text, state.rate);
      return sheet(`<div class="spread"><div><h2 id="sheet-title" lang="en" style="font-size:30px">${esc(w.text)}</h2><div class="muted ipa">${esc(w.ipa)}</div></div>
        <div style="text-align:right"><b style="color:var(--stress);font-size:22px">${esc(w.ko)}</b><div class="tiny muted">${w.stress ? "강세 단어" : w.weak ? "약형(기능어)" : "보통"}</div></div></div>
        ${w.note ? `<p>${esc(w.note)}</p>` : ""}<div class="flow">${speakBtn(w.text, "다시 듣기", "word-speak")}</div>
        <div class="flow" style="margin-top:8px">${out("YouGlish US", youglish(w.text, "en-US"))}${out("YouGlish UK", youglish(w.text, "en-GB"))}${out("Cambridge", cambridge(w.text))}${out("Merriam-Webster", mw(w.text))}</div>`);
    }
    case "rule-detail": return sheet(ruleCard(rule(id)).replace('<article class="card"', '<article'));
    case "jump": { ui.search = ""; ui.rule = ui.source = ui.status = null; ui.open.add(id); closeSheet(); go("study"); return document.getElementById("card-" + id)?.scrollIntoView({ block: "start" }); }
    case "show-rule": return showCards({ rule: id });
    case "show-source": return showCards({ source: id });
    case "legend": return sheet(`<h2 id="sheet-title">표기 읽는 법</h2>${legendHTML()}`);
    case "close-sheet": return closeSheet();
    case "quiz-mode": speaker.stop(); ui.quizMode = t.dataset.v; return render();
    case "quiz-pick": { const r = ui.quiz, q = r.qs[r.i]; if (r.picked != null) return; r.picked = t.dataset.v; if (r.picked === q.answer) r.score++; else r.missed.push(q); return render(); }
    case "quiz-next": ui.quiz.picked = null; ui.quiz.i++; speaker.stop(); render(); return $("#view h2")?.scrollIntoView({ block: "center" });
    case "quiz-missed": ui.quiz = newRound(shuffle(ui.quiz.missed)); return render();
    case "quiz-restart": ui.quiz = newRound(questions()); return render();
    case "flash-flip": ui.flipped = !ui.flipped; return render();
    case "flash-move": speaker.stop(); ui.flash = (ui.flash + +t.dataset.v + wiki.expressions.length) % wiki.expressions.length; ui.flipped = false; return render();
    case "export": return exportBackup();
  }
});
document.addEventListener("toggle", (ev) => {
  const d = ev.target; if (d.tagName !== "DETAILS" || !d.dataset.id) return;
  d.open ? ui.open.add(d.dataset.id) : ui.open.delete(d.dataset.id);
}, true);
document.addEventListener("input", (ev) => {
  if (ev.target.id === "search") {
    ui.search = ev.target.value;
    const summary = ui.search.trim() ? `검색: “${ui.search.trim()}”` : "";
    $("#list").innerHTML = listHTML(visible(), summary); updateSpeech();
  }
});
document.addEventListener("change", (ev) => {
  const t = ev.target;
  if (t.dataset.act === "rate") setState((s) => { s.rate = Number(t.value); });
  if (t.dataset.act === "import-file" && t.files[0]) { t.files[0].text().then(importBackup); t.value = ""; }
});
document.addEventListener("keydown", (ev) => {
  if ((ev.key === "Enter" || ev.key === " ") && ev.target.dataset?.act === "reveal") { ev.preventDefault(); ev.target.click(); }
});
$("#sheet").addEventListener("close", () => { if (speaker.turns === 1) speaker.stop(); render(); });

async function start() {
  try {
    const [w, c] = await Promise.all([fetch("data/engwiki.json").then((r) => r.json()), fetch("audio/index.json").then((r) => r.json()).catch(() => ({}))]);
    wiki = w; clips = c;
    wiki.sources ||= []; wiki.expressions ||= []; wiki.phonetics ||= [];
  } catch {
    $("#view").innerHTML = `<div class="card">학습 자료를 불러오지 못했습니다. 인터넷 연결을 확인하고 다시 열어 주세요.</div>`;
    return;
  }
  render();
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    // 새 버전이 설치되면 한 번만 다시 불러옵니다(처음 설치 때는 그대로 둡니다).
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController && !speaker.text) location.reload(); });
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}
start();
