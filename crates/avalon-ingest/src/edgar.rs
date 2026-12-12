//! Free SEC EDGAR filing & earnings marker adapter (`$0` public SEC API, zero floats; WP-6).

use crate::fred::parse_iso_date_to_utc_ns;
use crate::vest_rest::http_json_request_blocking;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;

pub const EDGAR_SUBMISSIONS_BASE: &str = "https://data.sec.gov/submissions";
pub const EDGAR_USER_AGENT: &str = "AvalonTerminal/0.1 (local-first desktop; contact@avalon.dev)";
pub const DEFAULT_EDGAR_FORMS: &[&str] = &["10-K", "10-Q", "8-K"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EdgarFiling {
    pub form: String,
    pub filing_date: String,
    pub report_date: String,
    pub ts_ns: i64,
    pub accession_number: String,
    pub primary_document: String,
    pub description: String,
}

/// Normalize a numeric CIK (e.g. `"320193"` or `"0000320193"`) into SEC's 10-digit zero-padded form.
pub fn format_cik_10(cik: &str) -> Result<String, String> {
    let digits = cik
        .trim()
        .trim_start_matches("CIK")
        .trim_start_matches("cik");
    if digits.is_empty() || digits.len() > 10 || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(format!("invalid SEC CIK: {cik}"));
    }
    Ok(format!("{digits:0>10}"))
}

/// Parse SEC EDGAR `submissions/CIK##########.json` into sorted filing timeline markers.
pub fn parse_edgar_submissions_json(
    json_str: &str,
    allowed_forms: &[&str],
) -> Result<Vec<EdgarFiling>, String> {
    let root: Value =
        serde_json::from_str(json_str).map_err(|e| format!("invalid EDGAR JSON: {e}"))?;
    let recent = root
        .get("filings")
        .and_then(|f| f.get("recent"))
        .ok_or_else(|| "missing filings.recent in EDGAR JSON".to_string())?;

    let str_arr = |key: &str| -> Vec<&str> {
        recent
            .get(key)
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .map(|v| v.as_str().unwrap_or(""))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    };

    let forms = str_arr("form");
    let filing_dates = str_arr("filingDate");
    let report_dates = str_arr("reportDate");
    let accessions = str_arr("accessionNumber");
    let docs = str_arr("primaryDocument");
    let descs = str_arr("primaryDocDescription");

    let count = forms.len().min(filing_dates.len());
    let mut out = Vec::new();
    for i in 0..count {
        let form = forms[i];
        if !allowed_forms.is_empty() && !allowed_forms.contains(&form) {
            continue;
        }
        let filing_date = filing_dates[i];
        let Some(ts_ns) = parse_iso_date_to_utc_ns(filing_date) else {
            continue;
        };
        out.push(EdgarFiling {
            form: form.to_string(),
            filing_date: filing_date.to_string(),
            report_date: report_dates.get(i).copied().unwrap_or("").to_string(),
            ts_ns,
            accession_number: accessions.get(i).copied().unwrap_or("").to_string(),
            primary_document: docs.get(i).copied().unwrap_or("").to_string(),
            description: descs.get(i).copied().unwrap_or("").to_string(),
        });
    }
    out.sort_by_key(|f| f.ts_ns);
    Ok(out)
}

/// Fetch SEC EDGAR filings for a CIK with SEC-compliant `User-Agent`.
pub fn fetch_edgar_filings(cik: &str, allowed_forms: &[&str]) -> Result<Vec<EdgarFiling>, String> {
    let padded = format_cik_10(cik)?;
    let url = format!("{EDGAR_SUBMISSIONS_BASE}/CIK{padded}.json");
    let resp = http_json_request_blocking(
        "GET",
        &url,
        &[
            ("User-Agent", EDGAR_USER_AGENT),
            ("Accept", "application/json"),
        ],
        None,
        Duration::from_secs(12),
    )?;
    if resp.status != 200 {
        return Err(format!("SEC EDGAR HTTP {} for CIK{padded}", resp.status));
    }
    parse_edgar_submissions_json(&resp.body, allowed_forms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn edgar_cik_formatting_and_filing_marker_parsing() {
        assert_eq!(format_cik_10("320193").unwrap(), "0000320193");
        assert_eq!(format_cik_10("CIK0001045810").unwrap(), "0001045810");
        assert!(format_cik_10("AAPL").is_err());

        let sample = r#"{
            "cik": "320193",
            "filings": {
                "recent": {
                    "form": ["10-Q", "4", "10-K", "8-K"],
                    "filingDate": ["2026-08-01", "2026-07-15", "2025-11-01", "2026-05-02"],
                    "reportDate": ["2026-06-27", "2026-07-14", "2025-09-27", "2026-05-01"],
                    "accessionNumber": ["0000320193-26-000077", "0000320193-26-000070", "0000320193-25-000106", "0000320193-26-000050"],
                    "primaryDocument": ["aapl-20260627.htm", "f4.xml", "aapl-20250927.htm", "aapl-8k.htm"],
                    "primaryDocDescription": ["10-Q", "FORM 4", "10-K", "8-K"]
                }
            }
        }"#;
        let filings = parse_edgar_submissions_json(sample, DEFAULT_EDGAR_FORMS).unwrap();
        assert_eq!(filings.len(), 3);
        assert_eq!(filings[0].form, "10-K");
        assert_eq!(filings[1].form, "8-K");
        assert_eq!(filings[2].form, "10-Q");
        assert!(filings[0].ts_ns < filings[1].ts_ns && filings[1].ts_ns < filings[2].ts_ns);
    }
}
