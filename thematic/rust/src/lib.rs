//! Reference reader and tools for Thematic 0.1 files (`.thematic.jsonl`), in Rust.
//!
//! It gives the same results as `thematic.py` and `thematic.js`: the same problems, conflicts, revisions, state and
//! outline, and the same JSON with `--json`. `tests/conformance.py` runs every implementation on the same files.

use regex::Regex;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::sync::OnceLock;

pub const TYPES: [&str; 11] = ["project", "agent", "source", "excerpt", "code", "assign", "link", "note", "report", "param", "view"];
pub const PARAM_KINDS: [&str; 13] = [
    "binary", "count", "date", "datetime", "duration", "interval", "multi", "nominal", "ordinal", "proportion", "rank", "ratio", "text",
];
pub const META: [&str; 9] = ["type", "id", "by", "at", "inputs", "why", "base", "resolves", "_rev"];
const HIDDEN: [&str; 2] = ["retired", "rejected"];
const ORDER: [&str; 11] = ["project", "agent", "param", "source", "excerpt", "code", "assign", "link", "note", "report", "view"];

/// The fields of each record type that name another record.
fn refs(t: &str) -> &'static [&'static str] {
    match t {
        "excerpt" => &["source"],
        "assign" => &["excerpt", "code"],
        "code" => &["parent"],
        "link" => &["from", "to"],
        "note" => &["on"],
        "report" => &["parent", "cites"],
        _ => &[],
    }
}

fn alias(k: &str) -> &str {
    match k {
        "number" => "ratio",
        "category" => "nominal",
        "boolean" => "binary",
        other => other,
    }
}

/* ---------- values ---------- */

pub type Record = Map<String, Value>;
/// One record line: its line number in the file and the record, which carries its computed `_rev`.
pub type Line = (usize, Record);

/// Python's truthiness for JSON values.
fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map_or(false, |x| x != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(a)) => !a.is_empty(),
        Some(Value::Object(o)) => !o.is_empty(),
    }
}

fn s<'a>(r: &'a Record, k: &str) -> Option<&'a str> {
    r.get(k).and_then(|v| v.as_str())
}

/// Python-style equality: true == 1, 1 == 1.0, and objects equal regardless of key order.
fn canon(v: &Value) -> String {
    match v {
        Value::Bool(b) => if *b { "1".into() } else { "0".into() },
        Value::Number(n) => num(n.as_f64().unwrap_or(0.0)),
        Value::Array(a) => format!("[{}]", a.iter().map(canon).collect::<Vec<_>>().join(",")),
        Value::Object(o) => {
            let mut keys: Vec<&String> = o.keys().collect();
            keys.sort();
            format!("{{{}}}", keys.iter().map(|k| format!("{}:{}", Value::String((*k).clone()), canon(&o[*k]))).collect::<Vec<_>>().join(","))
        }
        other => other.to_string(),
    }
}
fn eq(a: &Value, b: &Value) -> bool {
    canon(a) == canon(b)
}
fn within(v: &Value, list: &[Value]) -> bool {
    list.iter().any(|x| eq(x, v))
}

/// A number as links show it: 12 not 12.0, otherwise its shortest form.
pub fn num(v: f64) -> String {
    if v.fract() == 0.0 && v.abs() < 1e16 { format!("{}", v as i64) } else { format!("{}", v) }
}

/// How Python's repr shows a value in messages: 'text', None, 12.
fn repr(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => "None".into(),
        Some(Value::String(t)) => {
            if t.contains('\'') && !t.contains('"') { format!("\"{}\"", t) } else { format!("'{}'", t.replace('\\', "\\\\").replace('\'', "\\'")) }
        }
        Some(Value::Bool(b)) => if *b { "True".into() } else { "False".into() },
        Some(Value::Number(n)) => n.to_string(),
        Some(other) => other.to_string(),
    }
}

/// A value as Python's str() writes it into text.
fn text(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => "None".into(),
        Some(Value::String(t)) => t.clone(),
        Some(Value::Number(n)) => n.as_f64().map(num).unwrap_or_default(),
        Some(other) => repr(Some(other)),
    }
}

fn iso_date_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:[.,]\d{1,6})?)?)?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2})?)?)?)?$").unwrap()
    })
}
fn iso_dur_re() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$").unwrap())
}

/// True for an ISO 8601 date, or date and time with an optional Z or offset.
pub fn iso_date(v: &Value) -> bool {
    let Some(t) = v.as_str() else { return false };
    let Some(m) = iso_date_re().captures(t) else { return false };
    let n = |i: usize| m.get(i).map_or(0, |x| x.as_str().parse::<u32>().unwrap_or(99));
    let (y, mo, d, h, mi, se) = (n(1), n(2), n(3), n(4), n(5), n(6));
    if !(1..=12).contains(&mo) || d < 1 || h > 23 || mi > 59 || se > 59 {
        return false;
    }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][(mo - 1) as usize];
    d <= days
}

pub fn duration_seconds(v: &Value) -> Option<f64> {
    if let Value::Number(n) = v {
        return n.as_f64();
    }
    let m = iso_dur_re().captures(v.as_str()?)?;
    if (1..=4).all(|i| m.get(i).is_none()) {
        return None;
    }
    let f = |i: usize| m.get(i).map_or(0.0, |x| x.as_str().parse::<f64>().unwrap_or(0.0));
    Some(f(1) * 86400.0 + f(2) * 3600.0 + f(3) * 60.0 + f(4))
}

pub fn level_values(prm: &Record) -> Vec<Value> {
    prm.get("levels").and_then(|l| l.as_array()).map_or(vec![], |l| {
        l.iter().map(|lv| if let Value::Object(o) = lv { o.get("value").cloned().unwrap_or(Value::Null) } else { lv.clone() }).collect()
    })
}

/// Why `v` is not a valid value for this param, or None.
pub fn invalid(prm: &Record, v: &Value) -> Option<String> {
    let kind = alias(s(prm, "kind").unwrap_or(""));
    let lv = level_values(prm);
    let x = if let Value::Number(n) = v { n.as_f64() } else { None };
    match kind {
        "binary" => {
            return if v.is_boolean() || (lv.len() == 2 && within(v, &lv)) { None } else { Some("not true/false or one of two levels".into()) };
        }
        "nominal" | "ordinal" => {
            if v.is_array() || v.is_object() {
                return Some("a single value is expected".into());
            }
            return if lv.is_empty() || within(v, &lv) { None } else { Some("not among levels".into()) };
        }
        "multi" => {
            let Some(a) = v.as_array() else { return Some("a list is expected".into()) };
            return if lv.is_empty() || a.iter().all(|y| within(y, &lv)) { None } else { Some("a value is not among levels".into()) };
        }
        "rank" | "count" => {
            let lo = if kind == "rank" { 1.0 } else { 0.0 };
            if !matches!(x, Some(f) if f.fract() == 0.0 && f >= lo) {
                return Some(format!("not a whole number ≥ {}", lo as i64));
            }
        }
        "ratio" => {
            if !matches!(x, Some(f) if f >= 0.0) {
                return Some("not a number ≥ 0".into());
            }
        }
        "interval" => {
            if x.is_none() {
                return Some("not a number".into());
            }
        }
        "proportion" => {
            let top = if s(prm, "unit") == Some("%") { 100.0 } else { 1.0 };
            if !matches!(x, Some(f) if (0.0..=top).contains(&f)) {
                return Some(format!("not within 0–{}", top as i64));
            }
        }
        "duration" => {
            if !matches!(duration_seconds(v), Some(f) if f >= 0.0) {
                return Some("not seconds ≥ 0 or ISO 8601 duration".into());
            }
        }
        "date" | "datetime" => {
            if !iso_date(v) {
                return Some("not an ISO date".into());
            }
            if kind == "date" && v.as_str().map_or(0, |t| t.chars().count()) != 10 {
                return Some("not YYYY-MM-DD".into());
            }
        }
        _ => {}
    }
    if let Some(f) = x {
        let below = prm.get("min").and_then(|m| m.as_f64()).map_or(false, |m| f < m);
        let above = prm.get("max").and_then(|m| m.as_f64()).map_or(false, |m| f > m);
        if below || above {
            return Some("outside min/max".into());
        }
    }
    None
}

pub fn get_path<'a>(rec: &'a Record, key: &str) -> Option<&'a Value> {
    let mut parts = key.split('.');
    let mut cur = rec.get(parts.next()?)?;
    for p in parts {
        cur = cur.as_object()?.get(p)?;
    }
    if cur.is_null() { None } else { Some(cur) }
}

/* ---------- reading ---------- */

/// A line's revision: the first 12 hex characters of SHA-256 of the line as stored.
pub fn rev_of(t: &str) -> String {
    let h = Sha256::digest(t.as_bytes());
    h.iter().take(6).map(|b| format!("{:02x}", b)).collect()
}

/// Split a file into lines on newline only. U+2028 and other separators are legal inside JSON strings.
pub fn lines_of(t: &str) -> Vec<&str> {
    t.split('\n').map(|l| l.strip_suffix('\r').unwrap_or(l)).collect()
}

pub fn parse_lines(t: &str) -> Result<Vec<Line>, String> {
    let mut out = vec![];
    for (i, line) in lines_of(t).into_iter().enumerate() {
        let st = line.trim();
        if st.is_empty() || st.starts_with("//") {
            continue;
        }
        let mut r: Record = serde_json::from_str(st).map_err(|e| format!("line {}: {}", i + 1, e))?;
        r.insert("_rev".into(), Value::String(rev_of(st)));
        out.push((i + 1, r));
    }
    Ok(out)
}

pub fn read_lines(path: &str) -> Result<Vec<Line>, String> {
    parse_lines(&fs::read_to_string(path).map_err(|e| format!("{}: {}", path, e))?)
}

/// A record's id as a key: the string, or the JSON text of a non-string id, or "" when there is none.
fn id_key(r: &Record) -> String {
    match r.get("id") {
        Some(Value::String(t)) => t.clone(),
        None | Some(Value::Null) => "\u{0}none".into(),
        Some(other) => other.to_string(),
    }
}
fn rev(r: &Record) -> &str {
    s(r, "_rev").unwrap_or("")
}

/// The current state of every record, and each id's lines, in file order.
pub struct Folded {
    pub order: Vec<String>,
    pub state: HashMap<String, Record>,
    pub history: HashMap<String, Vec<Line>>,
}

impl Folded {
    pub fn records(&self) -> impl Iterator<Item = &Record> {
        self.order.iter().map(move |k| &self.state[k])
    }
    pub fn live(&self, t: &str) -> Vec<&Record> {
        self.records().filter(|r| s(r, "type") == Some(t) && !HIDDEN.contains(&s(r, "status").unwrap_or(""))).collect()
    }
    fn last_line(&self, id: &str) -> usize {
        self.history.get(id).and_then(|h| h.last()).map_or(0, |l| l.0)
    }
}

/// Apply the merge rule: later lines overwrite the fields they carry, null removes a field. Duplicate lines are skipped.
pub fn fold(lines: &[Line]) -> Folded {
    let (mut order, mut state, mut history, mut seen) = (vec![], HashMap::<String, Record>::new(), HashMap::<String, Vec<Line>>::new(), HashSet::new());
    for (n, r) in lines {
        if !seen.insert(rev(r).to_string()) {
            continue;
        }
        let k = id_key(r);
        history.entry(k.clone()).or_default().push((*n, r.clone()));
        match state.get_mut(&k) {
            Some(cur) => {
                for (f, v) in r.iter().filter(|(f, _)| f.as_str() != "_rev") {
                    if v.is_null() {
                        cur.shift_remove(f);
                    } else {
                        cur.insert(f.clone(), v.clone());
                    }
                }
            }
            None => {
                order.push(k.clone());
                state.insert(k, r.iter().filter(|(f, v)| f.as_str() != "_rev" && !v.is_null()).map(|(f, v)| (f.clone(), v.clone())).collect());
            }
        }
    }
    Folded { order, state, history }
}

pub fn load(path: &str) -> Result<Folded, String> {
    Ok(fold(&read_lines(path)?))
}

/// Concurrent edits: lines for one record with the same base that set the same field to different values.
pub fn conflicts(lines: &[Line]) -> Vec<Value> {
    let mut ids: Vec<String> = vec![];
    let mut by_id: HashMap<String, Vec<&Line>> = HashMap::new();
    for l in lines {
        let k = id_key(&l.1);
        if !by_id.contains_key(&k) {
            ids.push(k.clone());
        }
        by_id.entry(k).or_default().push(l);
    }
    let mut out = vec![];
    for k in ids {
        let ls = &by_id[&k];
        let mut bases: Vec<String> = vec![];
        let mut groups: HashMap<String, Vec<&Line>> = HashMap::new();
        for l in ls {
            if let Some(b) = s(&l.1, "base").filter(|b| !b.is_empty()) {
                if !groups.contains_key(b) {
                    bases.push(b.to_string());
                }
                groups.entry(b.to_string()).or_default().push(l);
            }
        }
        let resolved: Vec<HashSet<String>> = ls
            .iter()
            .filter_map(|l| l.1.get("resolves").and_then(|v| v.as_array()).filter(|a| !a.is_empty()))
            .map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect())
            .collect();
        for b in bases {
            let g = &groups[&b];
            for i in 0..g.len() {
                for j in i + 1..g.len() {
                    let ((na, a), (nb, bb)) = (g[i], g[j]);
                    if rev(a) == rev(bb) {
                        continue;
                    }
                    let keys: Vec<Value> = a
                        .iter()
                        .filter(|(f, v)| !META.contains(&f.as_str()) && bb.get(*f).map_or(false, |w| !eq(v, w)))
                        .map(|(f, _)| Value::String(f.clone()))
                        .collect();
                    if !keys.is_empty() {
                        let closed = resolved.iter().any(|st| st.contains(rev(a)) && st.contains(rev(bb)));
                        let mut c = Map::new();
                        c.insert("id".into(), a.get("id").cloned().unwrap_or(Value::Null));
                        c.insert("fields".into(), Value::Array(keys));
                        c.insert("lines".into(), Value::from(vec![*na, *nb]));
                        c.insert("revs".into(), Value::from(vec![rev(a), rev(bb)]));
                        c.insert("by".into(), Value::Array(vec![a.get("by").cloned().unwrap_or(Value::Null), bb.get("by").cloned().unwrap_or(Value::Null)]));
                        c.insert("open".into(), Value::Bool(!closed));
                        out.push(Value::Object(c));
                    }
                }
            }
        }
    }
    out
}

// Python's urllib.parse.quote with its default safe "/".
fn quote(t: &str) -> String {
    let mut o = String::new();
    for b in t.bytes() {
        if b.is_ascii_alphanumeric() || b"_.-~/".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{:02X}", b));
        }
    }
    o
}

// Python's round(x, 2): round half to even.
fn round2(x: f64) -> f64 {
    let s = x * 100.0;
    let f = s.floor();
    let r = if ((s - f) - 0.5).abs() < 1e-9 { if f % 2.0 == 0.0 { f } else { f + 1.0 } } else { s.round() };
    r / 100.0
}

/// A link to the exact place a locator points to, following the conventions in the specification.
pub fn deep_link(src: &Record, loc: Option<&Value>) -> Option<String> {
    let loc = match loc? {
        Value::Array(a) => a.first()?.as_object()?,
        Value::Object(o) => o,
        _ => return None,
    };
    if src.is_empty() || loc.is_empty() {
        return None;
    }
    let empty = Map::new();
    let f = src.get("file").and_then(|v| v.as_object()).unwrap_or(&empty);
    let base = [src.get("url"), f.get("url"), f.get("path")].into_iter().find(|v| truthy(*v)).flatten()?.as_str()?.to_string();
    let kind = s(src, "kind").unwrap_or("").to_lowercase();
    let mime = s(f, "mime").unwrap_or("");
    let start = loc.get("start").filter(|v| !v.is_null()).and_then(|v| v.as_f64());
    let end = loc.get("end").filter(|v| !v.is_null()).and_then(|v| v.as_f64());
    if base.contains("youtube.com") || base.contains("youtu.be") {
        return Some(match start {
            Some(t) => format!("{}{}t={}", base, if base.contains('?') { "&" } else { "?" }, t.trunc() as i64),
            None => base,
        });
    }
    if loc.contains_key("page") && (kind == "pdf" || mime == "application/pdf" || base.to_lowercase().ends_with(".pdf")) {
        return Some(format!("{}#page={}", base, text(loc.get("page"))));
    }
    if loc.contains_key("box") && (kind == "image" || mime.starts_with("image/")) {
        let b: Vec<String> = loc["box"].as_array()?.iter().map(|v| num(round2(v.as_f64().unwrap_or(0.0) * 100.0))).collect();
        return Some(format!("{}#xywh=percent:{}", base, b.join(",")));
    }
    if let Some(t) = start {
        if kind == "audio" || kind == "video" || mime.starts_with("audio/") || mime.starts_with("video/") {
            return Some(format!("{}#t={}{}", base, num(t), end.map_or(String::new(), |e| format!(",{}", num(e)))));
        }
    }
    if let Some(q) = loc.get("quote").and_then(|v| v.as_str()).filter(|q| !q.is_empty()) {
        if base.starts_with("http") {
            return Some(format!("{}#:~:text={}", base, quote(q)));
        }
    }
    if let Some(l) = loc.get("lines").and_then(|v| v.as_array()) {
        return Some(format!("{}#line={},{}", base, text(l.first()), text(l.get(1))));
    }
    if loc.contains_key("line") {
        return Some(format!("{}#line={}", base, text(loc.get("line"))));
    }
    Some(base)
}

/// A locator in words, for readers that cannot follow it.
pub fn where_(loc: Option<&Value>) -> String {
    let loc = match loc {
        Some(Value::Array(a)) => return a.iter().map(|x| where_(Some(x))).collect::<Vec<_>>().join("; "),
        Some(Value::Object(o)) if !o.is_empty() => o,
        _ => return String::new(),
    };
    let mut parts = vec![];
    if loc.contains_key("page") {
        parts.push(format!("page {}", text(loc.get("page"))));
    }
    if loc.contains_key("line") {
        parts.push(format!("line {}", text(loc.get("line"))));
    }
    if let Some(l) = loc.get("lines").and_then(|v| v.as_array()) {
        parts.push(format!("lines {}–{}", text(l.first()), text(l.get(1))));
    }
    if let Some(t) = loc.get("start").and_then(|v| v.as_f64()) {
        parts.push(format!("{}:{:02}", (t / 60.0).floor() as i64, t.rem_euclid(60.0).floor() as i64));
    }
    if loc.contains_key("box") {
        parts.push("region".into());
    }
    if loc.contains_key("sheet") {
        parts.push(format!("{}!{}", text(loc.get("sheet")), loc.get("cells").map_or(String::new(), |c| text(Some(c)))));
    }
    if loc.contains_key("field") {
        parts.push(text(loc.get("field")));
    }
    parts.join(", ")
}

/* ---------- views ---------- */

/// Live codes as (roots, children by parent id), each list sorted by order then label.
pub fn tree(f: &Folded) -> (Vec<&Record>, HashMap<String, Vec<&Record>>) {
    let codes = f.live("code");
    let ids: HashSet<&str> = codes.iter().filter_map(|c| s(c, "id")).collect();
    let mut roots = vec![];
    let mut children: HashMap<String, Vec<&Record>> = HashMap::new();
    for c in codes {
        match s(c, "parent").filter(|p| ids.contains(p)) {
            Some(p) => children.entry(p.to_string()).or_default().push(c),
            None => roots.push(c),
        }
    }
    let key = |c: &Record| (c.get("order").and_then(|v| v.as_f64()).unwrap_or(1e9), s(c, "label").unwrap_or("").to_string());
    let sort = |v: &mut Vec<&Record>| v.sort_by(|a, b| {
        let (ka, kb) = (key(a), key(b));
        ka.0.partial_cmp(&kb.0).unwrap_or(std::cmp::Ordering::Equal).then(ka.1.cmp(&kb.1))
    });
    sort(&mut roots);
    for v in children.values_mut() {
        sort(v);
    }
    (roots, children)
}

/// code id -> (distinct excerpts, distinct sources), rolled up through descendants.
pub fn counts(f: &Folded) -> HashMap<String, (usize, usize)> {
    let proj = f.live("project").into_iter().next();
    let primary_only = proj.and_then(|p| s(p, "counting")).unwrap_or("primary") == "primary";
    let excerpts: HashMap<&str, &Record> = f.live("excerpt").into_iter().filter_map(|x| Some((s(x, "id")?, x))).collect();
    let mut direct: HashMap<String, HashSet<String>> = HashMap::new();
    for a in f.live("assign") {
        let Some(x) = s(a, "excerpt").filter(|x| excerpts.contains_key(x)) else { continue };
        let primary = a.get("primary").map_or(true, |v| truthy(Some(v)));
        if primary || !primary_only {
            direct.entry(text(a.get("code"))).or_default().insert(x.to_string());
        }
    }
    let (roots, children) = tree(f);
    let mut out = HashMap::new();
    fn walk(c: &Record, children: &HashMap<String, Vec<&Record>>, direct: &HashMap<String, HashSet<String>>,
            excerpts: &HashMap<&str, &Record>, out: &mut HashMap<String, (usize, usize)>) -> HashSet<String> {
        let id = s(c, "id").unwrap_or("").to_string();
        let mut set = direct.get(&id).cloned().unwrap_or_default();
        for k in children.get(&id).map(|v| v.as_slice()).unwrap_or(&[]) {
            set.extend(walk(k, children, direct, excerpts, out));
        }
        let sources: HashSet<String> = set.iter().map(|x| text(excerpts[x.as_str()].get("source"))).collect();
        out.insert(id, (set.len(), sources.len()));
        set
    }
    for r in roots {
        walk(r, &children, &direct, &excerpts, &mut out);
    }
    out
}

pub fn outline(f: &Folded, quotes: bool) -> String {
    let (roots, children) = tree(f);
    let cnt = counts(f);
    let excerpts: HashMap<String, &Record> = f.live("excerpt").into_iter().map(|x| (text(x.get("id")), x)).collect();
    let sources: HashMap<String, &Record> = f.live("source").into_iter().map(|x| (text(x.get("id")), x)).collect();
    let mut by_code: HashMap<String, Vec<(&Record, &Record)>> = HashMap::new();
    for a in f.live("assign") {
        if let Some(x) = s(a, "excerpt").and_then(|x| excerpts.get(x)) {
            by_code.entry(text(a.get("code"))).or_default().push((a, x));
        }
    }
    let empty = Map::new();
    let proj = f.live("project").into_iter().next().unwrap_or(&empty);
    let mut out = vec![format!("# {}", s(proj, "name").unwrap_or("Thematic outline")), String::new()];
    if truthy(proj.get("about")) {
        out.push(text(proj.get("about")));
        out.push(String::new());
    }
    struct Ctx<'a> {
        children: &'a HashMap<String, Vec<&'a Record>>,
        cnt: &'a HashMap<String, (usize, usize)>,
        by_code: &'a HashMap<String, Vec<(&'a Record, &'a Record)>>,
        sources: &'a HashMap<String, &'a Record>,
        quotes: bool,
    }
    fn walk(c: &Record, depth: usize, cx: &Ctx, out: &mut Vec<String>) {
        let id = text(c.get("id"));
        let (n, s_) = cx.cnt.get(&id).copied().unwrap_or((0, 0));
        out.push(format!("{} {} · {} ({})", "#".repeat((depth + 2).min(6)), text(c.get("label")), n, s_));
        out.push(String::new());
        if truthy(c.get("def")) {
            out.push(format!("*{}*", text(c.get("def"))));
            out.push(String::new());
        }
        let empty = Map::new();
        let src_of = |x: &Record| -> &Record { cx.sources.get(&text(x.get("source"))).copied().unwrap_or(&empty) };
        let mut own: Vec<&(&Record, &Record)> = cx.by_code.get(&id).map(|v| v.iter().collect()).unwrap_or_default();
        own.sort_by_key(|(_, x)| s(src_of(x), "date").unwrap_or("").to_string());
        for (a, x) in &own {
            let src = src_of(x);
            let say = if truthy(x.get("say")) { x.get("say") } else { x.get("quote") };
            let mut line = format!("- {}", text(say));
            if cx.quotes && truthy(x.get("quote")) {
                line += &format!(" — \"{}\"", text(x.get("quote")));
            }
            let href = deep_link(src, x.get("loc")).or_else(|| s(src, "url").map(String::from));
            let label = [s(src, "date").map(String::from), Some(where_(x.get("loc")))]
                .into_iter().flatten().filter(|v| !v.is_empty()).collect::<Vec<_>>().join(", ");
            let label = if label.is_empty() { "source".to_string() } else { label };
            if let Some(h) = href.filter(|h| !h.is_empty()) {
                line += &format!(" ([{}]({}))", label, h);
            }
            let primary = a.get("primary").map_or(true, |v| truthy(Some(v)));
            out.push(line + if primary { "" } else { " *(also)*" });
        }
        if !own.is_empty() {
            out.push(String::new());
        }
        for k in cx.children.get(&id).map(|v| v.as_slice()).unwrap_or(&[]) {
            walk(k, depth + 1, cx, out);
        }
    }
    let cx = Ctx { children: &children, cnt: &cnt, by_code: &by_code, sources: &sources, quotes };
    for r in roots {
        walk(r, 0, &cx, &mut out);
    }
    out.join("\n")
}

/* ---------- checks ---------- */

pub struct Checked {
    pub problems: Vec<(usize, String)>,
    pub unchecked: Vec<String>,
}

pub fn check(path: &str) -> Result<Checked, String> {
    let lines = read_lines(path)?;
    let mut problems: Vec<(usize, String)> = vec![];
    let first_ok = lines.first().map_or(false, |(_, r)| s(r, "type") == Some("project") && (r.contains_key("thematic") || r.contains_key("sift")));
    if !first_ok {
        problems.push((1, "first line must be a project record with a thematic version".into()));
    }
    let agents: HashSet<String> = lines.iter().filter(|(_, r)| s(r, "type") == Some("agent")).map(|(_, r)| id_key(r)).collect();
    let ids: HashSet<String> = lines.iter().map(|(_, r)| id_key(r)).collect();
    let mut seen_type: HashMap<String, Option<String>> = HashMap::new();
    for (n, r) in &lines {
        let k = id_key(r);
        let t = s(r, "type").map(String::from);
        if seen_type.contains_key(&k) && !truthy(r.get("base")) && s(r, "by").unwrap_or("").starts_with("human:") {
            problems.push((*n, format!("{}: an interactive edit without base; concurrent edits cannot be checked", text(r.get("id")))));
        }
        for f in ["type", "id", "by", "at"] {
            if !r.contains_key(f) {
                problems.push((*n, format!("missing {}", f)));
            }
        }
        if !t.as_deref().map_or(false, |t| TYPES.contains(&t)) {
            problems.push((*n, format!("unknown type {}", repr(r.get("type")))));
        }
        if let Some(prev) = seen_type.get(&k) {
            if *prev != t {
                problems.push((*n, format!("id {} changes type from {} to {}", text(r.get("id")),
                                           prev.clone().unwrap_or("None".into()), t.clone().unwrap_or("None".into()))));
            }
        } else {
            seen_type.insert(k.clone(), t.clone());
        }
        if let Some(by) = r.get("by") {
            if !by.as_str().map_or(false, |b| agents.contains(b)) {
                problems.push((*n, format!("by {} is not an agent", repr(Some(by)))));
            }
        }
        let fields: Vec<&str> = refs(t.as_deref().unwrap_or("")).iter().copied().chain(["inputs"]).collect();
        for f in fields {
            let vals: Vec<&Value> = match r.get(f) {
                Some(Value::Array(a)) => a.iter().collect(),
                Some(v) => vec![v],
                None => vec![],
            };
            for v in vals {
                if !v.is_null() && !v.as_str().map_or(false, |x| ids.contains(x)) {
                    problems.push((*n, format!("{} {} does not exist", f, repr(Some(v)))));
                }
            }
        }
        if let Some(at) = r.get("at") {
            if !iso_date(at) {
                problems.push((*n, format!("at {} is not ISO 8601", repr(Some(at)))));
            }
        }
    }
    let f = fold(&lines);
    for c in f.live("code") {
        let id = id_key(c);
        let mut seen: HashSet<String> = HashSet::from([id.clone()]);
        let mut p = c.get("parent").filter(|v| truthy(Some(v))).map(|v| text(Some(v)));
        while let Some(pp) = p {
            if seen.contains(&pp) {
                problems.push((f.last_line(&id), format!("code {} is in a cycle", text(c.get("id")))));
                break;
            }
            seen.insert(pp.clone());
            p = f.state.get(&pp).and_then(|r| r.get("parent")).filter(|v| truthy(Some(v))).map(|v| text(Some(v)));
        }
    }
    for x in f.live("excerpt") {
        if !(truthy(x.get("quote")) || truthy(x.get("say"))) {
            problems.push((f.last_line(&id_key(x)), format!("excerpt {} has neither quote nor say", text(x.get("id")))));
        }
    }
    for prm in f.live("param") {
        let n = f.last_line(&id_key(prm));
        let kind = alias(s(prm, "kind").unwrap_or(""));
        let of = s(prm, "of").unwrap_or("");
        if !(of == "source" || of == "excerpt") || !truthy(prm.get("key")) || !PARAM_KINDS.contains(&kind) {
            problems.push((n, format!("param {} needs of (source|excerpt), key and a kind ({})", text(prm.get("id")), PARAM_KINDS.join(", "))));
            continue;
        }
        if kind == "ordinal" && !truthy(prm.get("levels")) {
            problems.push((n, format!("param {}: ordinal needs levels in order", text(prm.get("id")))));
        }
        let miss: Vec<Value> = prm.get("missing").and_then(|v| v.as_array()).cloned().unwrap_or_default();
        let key = s(prm, "key").unwrap_or("");
        let (mut whys, mut bad): (Vec<String>, HashMap<String, usize>) = (vec![], HashMap::new());
        for r in f.live(of) {
            let Some(v) = get_path(r, key) else { continue };
            if within(v, &miss) || kind == "text" {
                continue;
            }
            if let Some(why) = invalid(prm, v) {
                if !bad.contains_key(&why) {
                    whys.push(why.clone());
                }
                *bad.entry(why).or_insert(0) += 1;
            }
        }
        for why in whys {
            problems.push((n, format!("param {}: {} values {}", text(prm.get("id")), bad[&why], why)));
        }
    }
    for (n, r) in &lines {
        let mut refs_: Vec<String> = vec![];
        if let Some(b) = r.get("base").filter(|v| truthy(Some(v))) {
            refs_.push(text(Some(b)));
        }
        if let Some(a) = r.get("resolves").and_then(|v| v.as_array()) {
            refs_.extend(a.iter().map(|v| text(Some(v))));
        }
        for rf in refs_ {
            let earlier: HashSet<&str> = f.history.get(&id_key(r)).map_or(HashSet::new(), |h| h.iter().filter(|(m, _)| m < n).map(|(_, x)| rev(x)).collect());
            if !earlier.contains(rf.as_str()) {
                problems.push((*n, format!("base/resolves {} is not an earlier line of {}", rf, text(r.get("id")))));
            }
        }
    }
    let here = Path::new(path).canonicalize().map_err(|e| e.to_string())?.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    for src in f.live("source") {
        let Some(file) = src.get("file").and_then(|v| v.as_object()) else { continue };
        if let (Some(p), Some(h)) = (s(file, "path").filter(|p| !p.is_empty()), s(file, "sha256").filter(|h| !h.is_empty())) {
            let fp = here.join(p);
            if let Ok(bytes) = fs::read(&fp) {
                let got: String = Sha256::digest(&bytes).iter().map(|b| format!("{:02x}", b)).collect();
                if got != h {
                    problems.push((f.last_line(&id_key(src)), format!("source {}: {} has changed since it was fingerprinted; its locators are stale", text(src.get("id")), p)));
                }
            }
        }
    }
    let unchecked = f.live("excerpt").into_iter().filter(|x| truthy(x.get("quote")) && s(x, "check") != Some("ok")).map(|x| text(x.get("id"))).collect();
    Ok(Checked { problems, unchecked })
}

/* ---------- commands ---------- */

/// Counts in first-seen order, as Python's Counter keeps them.
pub struct Stats {
    pub lines: usize,
    pub records: usize,
    pub live_by_type: Vec<(String, usize)>,
    pub lines_by_agent: Vec<(String, usize)>,
}

fn tally<'a>(it: impl Iterator<Item = String>) -> Vec<(String, usize)> {
    let mut out: Vec<(String, usize)> = vec![];
    for k in it {
        match out.iter_mut().find(|(x, _)| *x == k) {
            Some(e) => e.1 += 1,
            None => out.push((k, 1)),
        }
    }
    out
}

pub fn stats(lines: &[Line]) -> Stats {
    let f = fold(lines);
    Stats {
        lines: lines.len(),
        records: f.order.len(),
        live_by_type: tally(f.records().filter(|r| !HIDDEN.contains(&s(r, "status").unwrap_or(""))).map(|r| text(r.get("type")))),
        lines_by_agent: tally(lines.iter().map(|(_, r)| text(r.get("by")))),
    }
}

pub fn revs(lines: &[Line], id: &str) -> Vec<Value> {
    lines
        .iter()
        .filter(|(_, r)| s(r, "id") == Some(id))
        .map(|(n, r)| {
            let mut o = Map::new();
            o.insert("rev".into(), Value::String(rev(r).into()));
            o.insert("line".into(), Value::from(*n));
            o.insert("by".into(), r.get("by").cloned().unwrap_or(Value::Null));
            o.insert("at".into(), r.get("at").cloned().unwrap_or(Value::Null));
            o.insert("fields".into(), Value::Array(r.keys().filter(|k| !META.contains(&k.as_str())).map(|k| Value::String(k.clone())).collect()));
            Value::Object(o)
        })
        .collect()
}

/// JSON as Python's json.dumps(..., ensure_ascii=False) writes a line: ", " and ": " between items.
pub fn py_dumps(v: &Value) -> String {
    match v {
        Value::Array(a) => format!("[{}]", a.iter().map(py_dumps).collect::<Vec<_>>().join(", ")),
        Value::Object(o) => format!("{{{}}}", o.iter().map(|(k, x)| format!("{}: {}", Value::String(k.clone()), py_dumps(x))).collect::<Vec<_>>().join(", ")),
        other => other.to_string(),
    }
}

pub fn merge(a: &str, b: &str, out: &str) -> Result<String, String> {
    let ta = fs::read_to_string(a).map_err(|e| e.to_string())?;
    let tb = fs::read_to_string(b).map_err(|e| e.to_string())?;
    let la: Vec<&str> = lines_of(&ta).into_iter().filter(|l| !l.trim().is_empty()).collect();
    let have: HashSet<String> = la.iter().filter(|l| !l.trim().starts_with("//")).map(|l| rev_of(l.trim())).collect();
    let lb: Vec<&str> = lines_of(&tb).into_iter().filter(|l| !l.trim().is_empty() && !l.trim().starts_with("//") && !have.contains(&rev_of(l.trim()))).collect();
    let all: Vec<&str> = la.iter().chain(lb.iter()).copied().collect();
    fs::write(out, all.join("\n") + "\n").map_err(|e| e.to_string())?;
    Ok(format!("wrote {}: {} lines from {}, {} new from {}", out, la.len(), a, lb.len(), b))
}

pub fn compact(path: &str, out: &str, log_ref: Option<&str>) -> Result<String, String> {
    let lines = read_lines(path)?;
    let f = fold(&lines);
    let last = lines.last().map(|(_, r)| rev(r).to_string());
    let rank = |r: &Record| ORDER.iter().position(|t| Some(*t) == s(r, "type")).unwrap_or(99);
    let mut recs: Vec<&Record> = f.records().filter(|r| !HIDDEN.contains(&s(r, "status").unwrap_or(""))).collect();
    recs.sort_by_key(|r| rank(r));
    let mut text_out = String::new();
    for r in &recs {
        let mut o: Record = r.iter().filter(|(k, _)| k.as_str() != "base" && k.as_str() != "resolves").map(|(k, v)| (k.clone(), v.clone())).collect();
        if s(&o, "type") == Some("project") {
            let mut c = Map::new();
            c.insert("from".into(), Value::String(Path::new(path).file_name().map(|x| x.to_string_lossy().into_owned()).unwrap_or_default()));
            c.insert("through".into(), last.clone().map_or(Value::Null, Value::String));
            c.insert("lines".into(), Value::from(lines.len()));
            if let Some(l) = log_ref {
                c.insert("log".into(), Value::String(l.into()));
            }
            o.insert("compacted".into(), Value::Object(c));
        }
        text_out += &py_dumps(&Value::Object(o));
        text_out.push('\n');
    }
    fs::write(out, text_out).map_err(|e| e.to_string())?;
    Ok(format!("wrote {}: {} records from {} lines (through rev {})", out, recs.len(), lines.len(), last.unwrap_or("None".into())))
}

/// The state as one JSON object: id -> record, in first-seen order.
pub fn state_json(f: &Folded) -> Value {
    let mut o = Map::new();
    for k in &f.order {
        let key = if k == "\u{0}none" { "null".to_string() } else { k.clone() };
        o.insert(key, Value::Object(f.state[k].clone()));
    }
    Value::Object(o)
}

pub fn repr_counts(v: &[(String, usize)]) -> String {
    format!("{{{}}}", v.iter().map(|(k, n)| format!("{}: {}", repr(Some(&Value::String(k.clone()))), n)).collect::<Vec<_>>().join(", "))
}
