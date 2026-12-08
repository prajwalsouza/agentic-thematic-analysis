//! The `thematic` command: the same commands and output as `thematic.py` and `thematic.js`.
//!
//!   thematic check FILE [--json]               validate; report problems, stale files and open conflicts
//!   thematic stats FILE [--json]               counts per record type and per agent
//!   thematic outline FILE [--quotes] [--json]  the Outline view as Markdown, with deep links
//!   thematic conflicts FILE [--json]           concurrent edits to the same field (open and resolved)
//!   thematic revs FILE ID [--json]             every line of one record with its revision (to use as a base)
//!   thematic fold FILE                         the current state of every record as JSON
//!   thematic merge A B OUT                     union of two copies: A's lines, then B's lines A lacks
//!   thematic compact FILE OUT [--log REF]      one line per live record; REF names where the full log lives

use serde_json::{Map, Value};
use std::process::exit;
use thematic::*;

const USAGE: &str = "usage: thematic check|stats|outline|conflicts|revs|fold|merge|compact FILE ... [--json]";

// Keys sorted, so the JSON matches thematic.py's json.dumps(sort_keys=True).
fn sorted(v: Value) -> Value {
    match v {
        Value::Object(o) => {
            let mut keys: Vec<String> = o.keys().cloned().collect();
            keys.sort();
            let mut out = Map::new();
            for k in keys {
                out.insert(k.clone(), sorted(o[&k].clone()));
            }
            Value::Object(out)
        }
        Value::Array(a) => Value::Array(a.into_iter().map(sorted).collect()),
        other => other,
    }
}
fn dump(v: Value) {
    println!("{}", serde_json::to_string_pretty(&sorted(v)).unwrap());
}
fn counts_obj(v: &[(String, usize)]) -> Value {
    Value::Object(v.iter().map(|(k, n)| (k.clone(), Value::from(*n))).collect())
}
fn fail(e: String) -> ! {
    eprintln!("{}", e);
    exit(2)
}

fn main() {
    let raw: Vec<String> = std::env::args().skip(1).collect();
    let as_json = raw.iter().any(|a| a == "--json");
    let a: Vec<&str> = raw.iter().map(String::as_str).filter(|x| *x != "--json").collect();
    if a.first() == Some(&"info") {
        let spec = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../spec/VERSION");
        let spec = std::fs::read_to_string(&spec).ok().map(|s| Value::String(s.trim().to_string())).unwrap_or(Value::Null);
        dump(serde_json::json!({"engine": "rust", "name": "Rust", "version": env!("CARGO_PKG_VERSION"), "spec": spec,
            "runtime": "Rust, native binary",
            "commands": ["info", "check", "stats", "outline", "conflicts", "revs", "fold", "merge", "compact"]}));
        return;
    }
    if a.len() < 2 {
        eprintln!("{}", USAGE);
        exit(1);
    }
    let (cmd, file) = (a[0], a[1]);
    match cmd {
        "check" => {
            let c = check(file).unwrap_or_else(|e| fail(e));
            let open = conflicts(&read_lines(file).unwrap_or_else(|e| fail(e))).iter().filter(|c| c["open"] == Value::Bool(true)).count();
            if as_json {
                let problems: Vec<Value> = c.problems.iter().map(|(n, m)| serde_json::json!({"line": n, "message": m})).collect();
                dump(serde_json::json!({"problems": problems, "unverified_quotes": c.unchecked, "open_conflicts": open}));
            } else {
                for (n, m) in &c.problems {
                    println!("line {}: {}", n, m);
                }
                println!("{} problems; {} quotes not verified; {} open conflicts", c.problems.len(), c.unchecked.len(), open);
            }
            exit(if c.problems.is_empty() { 0 } else { 1 });
        }
        "conflicts" => {
            let cs = conflicts(&read_lines(file).unwrap_or_else(|e| fail(e)));
            if as_json {
                return dump(Value::Array(cs));
            }
            for c in cs {
                let st = |k: &str, i: usize| c[k][i].as_str().map(String::from).unwrap_or_else(|| c[k][i].to_string());
                let fields: Vec<&str> = c["fields"].as_array().unwrap().iter().filter_map(|v| v.as_str()).collect();
                println!("{} {} {}: lines {} ({}) and {} ({}), revs {} {}",
                         if c["open"] == Value::Bool(true) { "OPEN    " } else { "resolved" }, c["id"].as_str().unwrap_or(""), fields.join(", "),
                         c["lines"][0], st("by", 0), c["lines"][1], st("by", 1), st("revs", 0), st("revs", 1));
            }
        }
        "revs" => {
            let id = a.get(2).copied().unwrap_or_else(|| fail(USAGE.into()));
            let rs = revs(&read_lines(file).unwrap_or_else(|e| fail(e)), id);
            if as_json {
                return dump(Value::Array(rs));
            }
            for r in rs {
                let fields: Vec<&str> = r["fields"].as_array().unwrap().iter().filter_map(|v| v.as_str()).collect();
                let t = |k: &str| r[k].as_str().map(String::from).unwrap_or_else(|| "None".into());
                println!("{}  line {}  {}  {}  {}", t("rev"), r["line"], t("by"), t("at"), if fields.is_empty() { "created".into() } else { fields.join(", ") });
            }
        }
        "fold" => dump(state_json(&load(file).unwrap_or_else(|e| fail(e)))),
        "merge" => {
            if a.len() < 4 {
                fail(USAGE.into());
            }
            println!("{}", merge(a[1], a[2], a[3]).unwrap_or_else(|e| fail(e)));
        }
        "compact" => {
            if a.len() < 3 {
                fail(USAGE.into());
            }
            let log = a.iter().position(|x| *x == "--log").and_then(|i| a.get(i + 1).copied());
            println!("{}", compact(a[1], a[2], log).unwrap_or_else(|e| fail(e)));
        }
        "stats" => {
            let st = stats(&read_lines(file).unwrap_or_else(|e| fail(e)));
            if as_json {
                return dump(serde_json::json!({"lines": st.lines, "records": st.records,
                    "live_by_type": counts_obj(&st.live_by_type), "lines_by_agent": counts_obj(&st.lines_by_agent)}));
            }
            println!("lines {} records {}", st.lines, st.records);
            println!("by type (live): {}", repr_counts(&st.live_by_type));
            println!("lines by agent: {}", repr_counts(&st.lines_by_agent));
        }
        "outline" => {
            let text = outline(&load(file).unwrap_or_else(|e| fail(e)), a.contains(&"--quotes"));
            if as_json {
                dump(serde_json::json!({"markdown": text}));
            } else {
                println!("{}", text);
            }
        }
        _ => {
            eprintln!("unknown command {}\n{}", cmd, USAGE);
            exit(2);
        }
    }
}
