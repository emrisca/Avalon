//! Free FRED public macro data adapter (`$0` direct CSV endpoint, local offline cache, zero floats; WP-6).

use crate::vest_rest::http_json_request_blocking;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const FRED_CSV_BASE_URL: &str = "https://fred.stlouisfed.org/graph/fredgraph.csv?id=";
pub const FRED_PROVENANCE_LABEL: &str = "Macro / Public Official";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FredObservation {
    pub date: String,
    pub ts_ns: i64,
    pub value_e9: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FredSeriesResult {
    pub series_id: String,
    pub provenance: String,
    pub from_cache: bool,
    pub observations: Vec<FredObservation>,
}

/// Extract a valid FRED series ID from a `FRED:<ID>` symbol (e.g., `FRED:DGS10` -> `DGS10`).
pub fn parse_fred_symbol(symbol: &str) -> Option<String> {
    let trimmed = symbol.trim();
    let rest = trimmed
        .strip_prefix("FRED:")
        .or_else(|| trimmed.strip_prefix("fred:"))?;
    let id = rest.trim().to_ascii_uppercase();
    if id.is_empty() || id.len() > 64 || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
    {
        return None;
    }
    Some(id)
}

/// Convert `YYYY-MM-DD` to UTC midnight Unix nanoseconds using exact Howard Hinnant civil-from-days math.
pub(crate) fn parse_iso_date_to_utc_ns(date: &str) -> Option<i64> {
    let mut parts = date.trim().split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let y_adj = if m <= 2 { y - 1 } else { y };
    let era = y_adj.div_euclid(400);
    let yoe = y_adj.rem_euclid(400);
    let m_adj = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * m_adj + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days_since_epoch = era * 146_097 + doe - 719_468;
    days_since_epoch
        .checked_mul(86_400)?
        .checked_mul(1_000_000_000)
}

/// Parse an exact ASCII decimal string (e.g. `"-4.32"`, `"314.159"`) into fixed-point `1e9` `i64`.
pub(crate) fn parse_decimal_e9(raw: &str) -> Option<i64> {
    let s = raw.trim();
    if s.is_empty() || s == "." {
        return None;
    }
    let (neg, digits) = if let Some(rest) = s.strip_prefix('-') {
        (true, rest)
    } else if let Some(rest) = s.strip_prefix('+') {
        (false, rest)
    } else {
        (false, s)
    };
    let (int_part, frac_part) = match digits.split_once('.') {
        Some((i, f)) => (i, f),
        None => (digits, ""),
    };
    if int_part.is_empty() && frac_part.is_empty() {
        return None;
    }
    if !int_part.bytes().all(|b| b.is_ascii_digit())
        || !frac_part.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let int_val: i128 = if int_part.is_empty() {
        0
    } else {
        int_part.parse().ok()?
    };
    let mut frac_val: i128 = 0;
    let mut scale: i128 = 100_000_000;
    for b in frac_part.bytes().take(9) {
        frac_val += i128::from(b - b'0') * scale;
        scale /= 10;
    }
    let combined = int_val.checked_mul(1_000_000_000)?.checked_add(frac_val)?;
    let signed = if neg { -combined } else { combined };
    i64::try_from(signed).ok()
}

/// Parse FRED's public CSV (`DATE,<ID>` or `observation_date,<ID>`), skipping missing `.` rows.
pub fn parse_fred_csv(csv: &str) -> Result<Vec<FredObservation>, String> {
    let mut out = Vec::new();
    let mut lines = csv.lines();
    let Some(header) = lines.next() else {
        return Err("empty FRED CSV".into());
    };
    if !header.contains(',') {
        return Err(format!("invalid FRED CSV header: {header}"));
    }
    for line in lines {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((date_raw, val_raw)) = trimmed.split_once(',') else {
            continue;
        };
        if val_raw.trim() == "." || val_raw.trim().is_empty() {
            continue;
        }
        let Some(ts_ns) = parse_iso_date_to_utc_ns(date_raw) else {
            continue;
        };
        let Some(value_e9) = parse_decimal_e9(val_raw) else {
            continue;
        };
        out.push(FredObservation {
            date: date_raw.trim().to_string(),
            ts_ns,
            value_e9,
        });
    }
    Ok(out)
}

pub fn fred_cache_path(cache_root: &Path, series_id: &str) -> PathBuf {
    cache_root
        .join("macro")
        .join(format!("FRED_{series_id}.csv"))
}

/// Load a FRED series from the local offline cache first; if absent and `allow_network` is true,
/// fetch the public `$0` FRED CSV endpoint and cache it atomically on disk.
pub fn load_or_fetch_fred_series(
    cache_root: &Path,
    symbol_or_id: &str,
    allow_network: bool,
) -> Result<FredSeriesResult, String> {
    let series_id = parse_fred_symbol(symbol_or_id)
        .or_else(|| parse_fred_symbol(&format!("FRED:{symbol_or_id}")))
        .ok_or_else(|| format!("invalid FRED series id: {symbol_or_id}"))?;
    let path = fred_cache_path(cache_root, &series_id);
    if path.exists() {
        let csv = fs::read_to_string(&path)
            .map_err(|e| format!("failed to read FRED cache {}: {e}", path.display()))?;
        let observations = parse_fred_csv(&csv)?;
        return Ok(FredSeriesResult {
            series_id,
            provenance: FRED_PROVENANCE_LABEL.to_string(),
            from_cache: true,
            observations,
        });
    }
    if !allow_network {
        return Err(format!(
            "FRED series {series_id} not cached locally and network access is disabled"
        ));
    }
    let url = format!("{FRED_CSV_BASE_URL}{series_id}");
    let resp = http_json_request_blocking(
        "GET",
        &url,
        &[("Accept", "text/csv")],
        None,
        Duration::from_secs(12),
    )?;
    if resp.status != 200 {
        return Err(format!("FRED HTTP {} for {series_id}", resp.status));
    }
    let observations = parse_fred_csv(&resp.body)?;
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp = path.with_extension("csv.tmp");
    if fs::write(&tmp, &resp.body).is_ok() {
        let _ = fs::rename(&tmp, &path);
    }
    Ok(FredSeriesResult {
        series_id,
        provenance: FRED_PROVENANCE_LABEL.to_string(),
        from_cache: false,
        observations,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fred_symbol_and_csv_parsing_with_offline_cache() {
        assert_eq!(parse_fred_symbol("FRED:DGS10").as_deref(), Some("DGS10"));
        assert_eq!(
            parse_fred_symbol("fred:cpiaucsl").as_deref(),
            Some("CPIAUCSL")
        );
        assert_eq!(parse_fred_symbol("FRED:../etc/passwd"), None);

        let csv = "observation_date,DGS10\n2026-01-01,.\n2026-01-02,4.57\n2026-01-05,-0.125\n";
        let obs = parse_fred_csv(csv).unwrap();
        assert_eq!(obs.len(), 2);
        assert_eq!(obs[0].date, "2026-01-02");
        assert_eq!(obs[0].value_e9, 4_570_000_000);
        assert_eq!(obs[1].value_e9, -125_000_000);
        assert!(obs[1].ts_ns > obs[0].ts_ns);

        let dir = std::env::temp_dir().join(format!("avalon_fred_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let cache_file = fred_cache_path(&dir, "DGS10");
        fs::create_dir_all(cache_file.parent().unwrap()).unwrap();
        fs::write(&cache_file, csv).unwrap();

        // Offline read succeeds with zero network requests
        let loaded = load_or_fetch_fred_series(&dir, "FRED:DGS10", false).unwrap();
        assert!(loaded.from_cache);
        assert_eq!(loaded.provenance, FRED_PROVENANCE_LABEL);
        assert_eq!(loaded.observations.len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }
}
