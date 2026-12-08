/* ---------- Engines and jobs ----------
   When the viewer is served by thematic/server.py it can start the reference engines (Python, JavaScript, Rust) and
   pipeline steps as separate processes, show what they print as they print it, and pause, resume, stop or send a
   message to them. Served any other way, these parts explain how to start the server instead. */

const E = { server: undefined, engines: [], info: {}, jobs: [], streams: new Map(), creators: [], lastJobs: 0 };
const engineInUse = () => store.get("engine", "python");

async function engApi(path, body) {
  const r = await fetch(`/api/${path}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}

async function engDetect() {
  if (E.server !== undefined) return E.server;
  try { E.server = await engApi("about"); } catch { E.server = null; }
  if (E.server) {
    E.engines = await engApi("engines");
    E.engines.forEach((e) => engApi(`engines/${e.id}/info`).then((i) => { E.info[e.id] = i; engRefresh(); }).catch((err) => { E.info[e.id] = { ok: false, error: err.message }; engRefresh(); }));
    engApi("creators").then((c) => { E.creators = c; engRefresh(); }).catch(() => {});
    engJobs();
    setInterval(engJobs, 2000);
  }
  engRefresh();
  return E.server;
}

async function engJobs() {
  try { E.jobs = await engApi("jobs"); } catch { return; }
  E.jobs.filter((j) => j.status === "running" || !E.streams.has(j.id)).forEach(engStream);
  engRefresh();
}

// each job's output arrives line by line as the process prints it
function engStream(job) {
  if (E.streams.has(job.id)) return;
  const st = { lines: [], es: new EventSource(`/api/jobs/${job.id}/stream`), stuck: false };
  E.streams.set(job.id, st);
  st.es.addEventListener("line", (ev) => { st.lines.push(JSON.parse(ev.data)); if (st.lines.length > 3000) st.lines.splice(0, 1000); engPaintJob(job.id); });
  st.es.addEventListener("job", (ev) => { const j = JSON.parse(ev.data); const k = E.jobs.findIndex((x) => x.id === j.id); if (k >= 0) E.jobs[k] = j; else E.jobs.unshift(j); if (j.status !== "running") st.es.close(); engPaintJob(job.id, true); engRefresh(); });
  st.es.onerror = () => { if (E.jobs.find((x) => x.id === job.id)?.status !== "running") st.es.close(); };
}

async function engStart(body) {
  try { const j = await engApi("jobs", body); E.jobs.unshift(j); engStream(j); engRefresh(); return j; }
  catch (e) { toast(e.message); }
}
async function engAct(id, act, body) {
  try { const j = await engApi(`jobs/${id}/${act}`, body || {}); const k = E.jobs.findIndex((x) => x.id === id); if (k >= 0) E.jobs[k] = j; engPaintJob(id, true); }
  catch (e) { toast(e.message); }
}

/* the path of the open file, as the server expects it (relative to the viewer's folder) */
function engFile() {
  const src = QS.get("src");
  if (src) return src;
  if (S.base) { try { const u = new URL(S.base), here = new URL(".", location.href); return u.href.startsWith(here.href) ? u.href.slice(here.href.length) : null; } catch {} }
  return null;
}

const jobState = (j) => (j.paused ? "paused" : j.status);
const since = (a, b) => fmtDurE((b ? Date.parse(b) : Date.now()) - Date.parse(a));
function fmtDurE(ms) { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`; }

// a job is a quiet log entry; its dot is the control: click to pause or resume, hold to stop
function jobHtml(j) {
  const st = jobState(j), running = j.status === "running";
  const tip = running ? `${j.paused ? "Paused. Click to resume" : "Click to pause"}; hold to stop${j.runs?.length ? " (running tasks finish first; hold again to end it now)" : ""}` : st;
  return `<div class="job ${st}" data-job="${esc(j.id)}">
    <div class="jh"><span class="jdot ${running ? "ctl" : ""}" ${running ? `data-hold="jstop" data-click="jpause"` : ""} title="${esc(tip)}" role="${running ? "button" : "img"}" aria-label="${esc(j.title)}: ${esc(tip)}"></span><b>${esc(j.title)}</b>
      <span class="muted jst">${esc(st)} · <span class="jel">${j.ended ? since(j.started, j.ended) : ""}</span>${j.code != null && j.code !== 0 ? ` · exit ${j.code}` : ""}</span>
      ${j.runs?.length ? `<a class="jlive" href="#/live" data-jlive="${esc(j.runs.at(-1))}">watch</a>` : ""}</div>
    <pre class="jout" aria-live="polite"></pre>
    ${running && j.runs?.length ? `<input class="lsay jsay" data-jmsg="${esc(j.id)}" placeholder="Say something to this run" aria-label="Message to ${esc(j.title)}" autocomplete="off">` : ""}</div>`;
}

// update one job in place: its header when its state changes, and its output as lines arrive
function engPaintJob(id, head) {
  document.querySelectorAll(`.job[data-job="${CSS.escape(id)}"]`).forEach((el) => {
    const j = E.jobs.find((x) => x.id === id);
    if (head && j) { const html = jobHtml(j); if (el.dataset.h !== html) { el.outerHTML = html; document.querySelectorAll(`.job[data-job="${CSS.escape(id)}"]`).forEach((n) => (n.dataset.h = html)); } return engPaintJob(id, false); }
    const pre = el.querySelector(".jout"), st = E.streams.get(id);
    if (!pre || !st) return;
    const atEnd = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 24;
    pre.textContent = st.lines.slice(-400).map((l) => l.text).join("\n");
    if (atEnd) pre.scrollTop = pre.scrollHeight;
  });
}

function jobsHtml(filter, empty) {
  const js = E.jobs.filter(filter);
  return js.length ? js.map(jobHtml).join("") : `<p class="muted">${empty}</p>`;
}

// what each engine said about the open file: checked by itself when the page opens, so agreement is visible
function engChecks(file) {
  if (!file || E.checkedFor === file) return;
  E.checkedFor = file; E.checks = {};
  E.engines.filter((e) => E.info[e.id]?.ok).forEach(async (e) => {
    const j = await engApi("jobs", { engine: e.id, command: "check", file }).catch(() => null);
    if (j) { E.checks[e.id] = { job: j.id, t0: Date.now() }; engStream(j); }
  });
}
function checkOf(eid) {
  const c = E.checks?.[eid]; if (!c) return null;
  const j = E.jobs.find((x) => x.id === c.job), st = E.streams.get(c.job);
  const last = st?.lines.at(-1)?.text || "";
  const m = /(\d+) problems; (\d+) quotes not verified; (\d+) open conflicts/.exec(last);
  return { done: j && j.status !== "running", m, ms: j?.ended ? Date.parse(j.ended) - Date.parse(j.started) : null };
}

const LOGO = { python: "brand-python", javascript: "brand-js", rust: "brand-rust" };

function enginesPage() {
  if (E.server === undefined) return `<div class="skrows"><span class="sk line" style="width:40%"></span><span class="sk line" style="width:70%"></span></div>`;
  if (!E.server) return `<p class="lede">Engines run from a small local server, so the viewer can start them, watch them and stop them. Start it from the repository folder, then open the viewer from the address it prints.</p>
    <pre class="mono ecmd">python3 thematic/server.py</pre>`;
  const file = engFile(), using = engineInUse();
  if (E.engines.length && E.engines.every((e) => E.info[e.id])) engChecks(file);
  const checks = Object.fromEntries(E.engines.map((e) => [e.id, checkOf(e.id)]));
  const done = Object.values(checks).filter((c) => c?.m);
  const agree = done.length > 1 && done.every((c) => c.m[0] === done[0].m[0]);
  const maxMs = Math.max(1, ...done.map((c) => c.ms || 0));
  const COLS = [[1, "Problems", "triangle-exclamation", "Lines the engine could not accept, such as a missing field"], [2, "Unverified quotes", "quote-left", "Quotes no tool has found word for word in their source"], [3, "Open conflicts", "code-merge", "Places where two people changed the same thing at once and nobody has chosen yet"]];
  const cell = (c, k) => { const [, lab, ic] = COLS[k - 1]; return !file ? "" : !c || !c.done ? `<span class="sk line" style="width:28px"></span>` : c.m ? `<span class="eic" aria-hidden="true">${icon(ic)}</span><b title="${esc(lab)}">${c.m[k]}</b><span class="sr">${esc(lab)}</span>` : "–"; };
  const rows = (E.engines.length ? E.engines : [{}, {}, {}]).map((e) => {
    if (!e.id) return `<div class="etr"><span class="sk dot"></span><span class="sk line" style="width:140px"></span></div>`;
    const i = E.info[e.id], ok = i?.ok, c = checks[e.id], on = using === e.id;
    return `<div class="etr ${on ? "on" : ""} ${ok ? "pick" : "off"}" data-euse="${esc(e.id)}" ${e.buildable ? `data-hold="ebuild"` : ""} title="${ok ? (on ? "In use" : "Click to use") : esc(i?.error || "")}${e.buildable ? ". Hold to rebuild." : ""}" role="radio" aria-checked="${on}">
      <span class="elogo">${icon(LOGO[e.id] || "microchip")}</span>
      <span class="ename2"><b>${esc(e.name)}</b>${on ? `<i class="inuse">${icon("check")}</i>` : ""}<small>${ok ? esc(i.runtime) : i ? `<span class="warn">${esc(i.error || "not available")}</span>` : `<span class="sk line" style="width:80px"></span>`}</small></span>
      ${COLS.map(([k, lab, , about]) => `<span class="enum" title="${esc(lab)}: ${esc(about)}">${cell(c, k)}</span>`).join("")}
      <span class="ebar" title="Time to check this file">${c?.ms ? `<span class="eic" aria-hidden="true">${icon("clock")}</span><i style="width:${(c.ms / maxMs) * 100}%"></i><em>${c.ms} ms</em>` : ""}</span></div>`;
  }).join("");
  // the conformance test as a matrix: one square per comparison, grouped by file, one row per engine
  const conf = E.jobs.find((j) => j.kind === "conformance"), cst = conf && E.streams.get(conf.id);
  let data = null; try { data = cst && JSON.parse(cst.lines.map((l) => l.text).join("\n")); } catch {}
  let matrix = "";
  if (data) {
    const files = [...new Set(data.comparisons.map((c) => c.file))], engines = [...new Set(data.comparisons.map((c) => c.engine))];
    matrix = `<div class="emx" style="--files:${files.length}"><span></span>${files.map((f) => `<span class="emxf" title="${esc(f)}">${esc(f.replace(/\.thematic\.jsonl$/, ""))}</span>`).join("")}
      ${engines.map((en) => `<span class="emxe">${icon(LOGO[en] || "microchip")}${esc(en[0].toUpperCase() + en.slice(1))}</span>${files.map((f) => `<span class="emxc">${data.comparisons.filter((c) => c.engine === en && c.file === f).map((c) => `<i class="${c.match ? "ok" : "bad"}" title="${esc(c.command)}: ${c.match ? "same as Python" : "differs from Python"}"></i>`).join("")}</span>`).join("")}`).join("")}</div>`;
  } else if (conf?.status === "running") matrix = `<div class="skrows"><span class="sk line" style="width:70%"></span><span class="sk line" style="width:55%"></span></div>`;
  return `<p class="lede">Three engines read Thematic files. Each one checked the open file on its own; click an engine to use it.</p>
    <div class="etab" role="radiogroup" aria-label="Engine in use">
      <div class="eth"><span></span><span>Engine</span>${COLS.map(([, lab, ic, about]) => `<span class="enum" title="${esc(lab)}: ${esc(about)}"><span class="lt">${esc(lab)}</span><span class="eic">${icon(ic)}</span></span>`).join("")}<span title="Time to check this file"><span class="lt">Time to check this file</span><span class="eic">${icon("clock")}</span></span></div>
      ${rows}</div>
    <p class="eagree">${agree ? `${icon("check")}All ${done.length} engines give the same answer for <b>${esc((file || "").split("/").pop())}</b>.` : done.length > 1 ? `<span class="warn">The engines disagree about this file.</span>` : ""}</p>
    <div class="econf" data-hold="econf" title="Hold to compare every engine again" role="button" aria-label="Conformance test. Hold to run it again.">
      <h3>${icon("vial")}Do they agree everywhere?</h3>
      <p class="muted">${data ? `${data.matched} of ${data.checked} comparisons give the same result as Python. Each square is one command on one test file; point at it to see which.` : conf?.status === "running" ? "Comparing every engine on the test files" : "Hold here to compare every engine with Python on the test files."}</p>
      ${matrix}</div>
    <div class="eblock"><h3>${icon("terminal")}Jobs</h3><div class="jobs" id="ejobs">${jobsHtml((j) => !Object.values(E.checks || {}).some((c) => c.job === j.id) && j.kind !== "conformance", `<span class="muted">Nothing else has run.</span>`)}</div></div>`;
}

function liveControls() { return ""; }

let engRefreshQueued = false;
function engRefresh() {
  if (engRefreshQueued) return;
  engRefreshQueued = true;
  requestAnimationFrame(() => {
    engRefreshQueued = false;
    const page = document.getElementById("engines-page");
    // redraw only when what the page shows has changed, so buttons are never replaced under the pointer
    const put = (el, html) => { if (el && el.dataset.h !== html && !el.querySelector("input:focus,select:focus")) { el.dataset.h = html; el.innerHTML = html; E.jobs.forEach((j) => engPaintJob(j.id)); } };
    put(page, page && enginesPage());
    put(document.getElementById("lcontrols"), liveControls());
    engFoot();
  });
}

// the engine in use, at the foot of the sidebar, as in Tosi
function engFoot() {
  const el = document.getElementById("engine");
  if (!el) return;
  if (!E.server) { el.innerHTML = ""; return; }
  const e = E.engines.find((x) => x.id === engineInUse()), i = E.info[engineInUse()];
  const running = E.jobs.filter((j) => j.status === "running").length;
  el.innerHTML = `<span class="ic"><i class="dot ${i ? (i.ok ? "ok" : "bad") : "sk"}"></i></span><span class="label">Engine <b>${esc(e?.name || "")}</b>${running ? ` · ${running} running` : ""}</span>`;
  el.title = `Using the ${e?.name || ""} engine${running ? `, ${running} job${running > 1 ? "s" : ""} running` : ""}`;
}

setInterval(() => document.querySelectorAll(".job.running .jel, .job.paused .jel").forEach((el) => { const j = E.jobs.find((x) => x.id === el.closest(".job").dataset.job); if (j) el.textContent = since(j.started, j.ended); }), 1000);

// click and hold: a short press clicks, a press of 700 ms holds; holds do the weightier thing
let engHold = null;
document.addEventListener("pointerdown", (e) => {
  const t = e.target.closest("[data-hold]");
  if (!t || S.route === "live") return;
  t.classList.add("holding");
  engHold = { t, fired: false, timer: setTimeout(() => { engHold.fired = true; t.classList.remove("holding"); engHoldAct(t); }, 700) };
});
document.addEventListener("pointerup", () => { if (engHold) { clearTimeout(engHold.timer); engHold.t.classList.remove("holding"); setTimeout(() => (engHold = null), 0); } });
function engHoldAct(t) {
  if (t.dataset.hold === "ebuild") { engStart({ build: t.dataset.euse }); toast("Rebuilding the Rust engine"); }
  if (t.dataset.hold === "econf") { engStart({ conformance: true }); }
  if (t.dataset.hold === "jstop") { const id = t.closest(".job").dataset.job, j = E.jobs.find((x) => x.id === id); toast(j?.runs?.length && !j.stops ? "Stopping: running tasks finish, the rest are skipped. Hold again to end it now." : "Ending it now"); engAct(id, "stop"); }
}
document.addEventListener("click", (e) => {
  if (engHold?.fired) return;
  const t = e.target.closest("[data-euse],[data-click],[data-jlive]");
  if (!t) return;
  if (t.dataset.jlive) { liveGo(t.dataset.jlive); return; }
  if (t.dataset.click === "jpause") { const id = t.closest(".job").dataset.job, j = E.jobs.find((x) => x.id === id); return engAct(id, j?.paused ? "resume" : "pause"); }
  if (t.dataset.euse && t.classList.contains("pick")) { store.set("engine", t.dataset.euse); E.checkedFor = E.checkedFor; return engRefresh(); }
});
document.addEventListener("keydown", (e) => {
  const f = e.target;
  if (f.dataset?.jmsg && e.key === "Enter") { const text = f.value.trim(); if (!text) return; engAct(f.dataset.jmsg, "message", { text }); f.value = ""; toast("Sent. The run records it within a second."); }
});
