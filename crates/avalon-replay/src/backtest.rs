//! Single-instrument bar research. Each trial owns a fresh in-memory paper journal.
use crate::analytics::{RealizedReport, realized_report};
use avalon_core::{BookState, InstrumentId, PriceE9, QtyE9, TimestampNs};
use avalon_oms::{JournalMode, LocalPaperOms, OrderJournal, OrderRequest, OrderSide, OrderType};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::VecDeque;
use std::path::Path;
use uuid::Uuid;

pub const EMA_MODEL: &str = "ema-next-open-v1";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Strategy {
    #[default]
    EmaCross,
    RsiReversion,
    DonchianBreakout,
}

impl Strategy {
    pub fn model(self) -> &'static str {
        match self {
            Self::EmaCross => EMA_MODEL,
            Self::RsiReversion => "rsi-next-open-v1",
            Self::DonchianBreakout => "donchian-next-open-v1",
        }
    }

    pub fn lookback(self, (first, second): (usize, usize)) -> Option<usize> {
        match self {
            Self::EmaCross if first >= 2 && first < second => Some(second),
            Self::RsiReversion | Self::DonchianBreakout if first >= 2 && second == 0 => Some(first),
            _ => None,
        }
    }

    fn is_ema(&self) -> bool {
        *self == Self::EmaCross
    }
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bar {
    pub open_ns: i64,
    pub close_ns: i64,
    pub open_e9: i64,
    pub close_e9: i64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub high_e9: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub low_e9: Option<i64>,
}

#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Params {
    #[serde(default, skip_serializing_if = "Strategy::is_ema")]
    pub strategy: Strategy,
    pub fast: usize,
    pub slow: usize,
    pub qty_e9: i64,
    pub fee_bps: u16,
    pub capital_micros: i64,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SweepInput {
    #[serde(default, skip_serializing_if = "Strategy::is_ema")]
    pub strategy: Strategy,
    pub version: u8,
    pub model: String,
    pub bars: Vec<Bar>,
    pub periods: Vec<(usize, usize)>,
    pub capital_micros: i64,
    pub qty_e9: i64,
    pub fee_bps: u16,
}

impl SweepInput {
    pub fn candidates(&self) -> Result<impl Iterator<Item = Params> + '_, String> {
        let periods = &self.periods;
        let size = self.bars.len();
        if self.version != 1 || self.model != self.strategy.model() {
            return Err("Unsupported sweep version or model".into());
        }
        if periods.is_empty()
            || periods.len() > 64
            || size.saturating_mul(periods.len()) > 2_000_000
        {
            return Err("Choose up to 64 trials and two million trial-bars per sweep".into());
        }
        if periods
            .iter()
            .any(|&pair| self.strategy.lookback(pair).is_none_or(|n| n >= size))
        {
            return Err("Invalid periods for this strategy or history length".into());
        }
        Ok(periods.iter().map(|&(fast, slow)| Params {
            strategy: self.strategy,
            fast,
            slow,
            capital_micros: self.capital_micros,
            qty_e9: self.qty_e9,
            fee_bps: self.fee_bps,
        }))
    }
}

#[derive(Deserialize, Serialize)]
pub struct Fill {
    pub signal_ns: i64,
    pub fill_ns: i64,
    pub side: OrderSide,
    pub price_e9: i64,
    pub qty_e9: i64,
    pub fee_micros: String,
    #[serde(default)]
    pub reduce_only: bool,
}

#[derive(Serialize)]
pub struct Outcome {
    pub model: &'static str,
    pub bars_sha256: String,
    pub params: Params,
    pub fills: Vec<Fill>,
    pub realized: RealizedReport,
    pub ending_position_e9: i64,
    pub ending_equity_micros: String,
    pub max_close_drawdown_micros: String,
}

struct Ema {
    period: usize,
    count: usize,
    sum: i128,
    value: Option<i128>,
}
impl Ema {
    fn new(period: usize) -> Self {
        Self {
            period,
            count: 0,
            sum: 0,
            value: None,
        }
    }
    fn push(&mut self, price: i64) -> Option<i128> {
        let price = i128::from(price);
        if let Some(previous) = self.value {
            self.value = Some(previous + 2 * (price - previous) / (self.period as i128 + 1));
        } else {
            self.count += 1;
            self.sum += price;
            if self.count == self.period {
                self.value = Some(self.sum / self.period as i128);
            }
        }
        self.value
    }
}

enum Signal {
    Ema {
        fast: Ema,
        slow: Ema,
        previous: Option<i128>,
    },
    Rsi(Rsi),
    Donchian(Donchian),
}

impl Signal {
    fn new(params: Params) -> Self {
        match params.strategy {
            Strategy::EmaCross => Self::Ema {
                fast: Ema::new(params.fast),
                slow: Ema::new(params.slow),
                previous: None,
            },
            Strategy::RsiReversion => Self::Rsi(Rsi::new(params.fast)),
            Strategy::DonchianBreakout => Self::Donchian(Donchian::new(params.fast)),
        }
    }

    fn push(
        &mut self,
        index: usize,
        bar: &Bar,
        digest: &mut Sha256,
    ) -> Result<Option<OrderSide>, String> {
        Ok(match self {
            Self::Ema {
                fast,
                slow,
                previous,
            } => {
                let (Some(fast), Some(slow)) = (fast.push(bar.close_e9), slow.push(bar.close_e9))
                else {
                    return Ok(None);
                };
                let diff = fast - slow;
                match previous.replace(diff) {
                    Some(prev) if prev <= 0 && diff > 0 => Some(OrderSide::Buy),
                    Some(prev) if prev >= 0 && diff < 0 => Some(OrderSide::Sell),
                    _ => None,
                }
            }
            Self::Rsi(rsi) => rsi.push(bar.close_e9),
            Self::Donchian(channel) => {
                let (Some(high), Some(low)) = (bar.high_e9, bar.low_e9) else {
                    return Err(format!(
                        "Donchian breakout requires high and low prices at bar {index}"
                    ));
                };
                if low <= 0
                    || low > bar.open_e9.min(bar.close_e9)
                    || high < bar.open_e9.max(bar.close_e9)
                {
                    return Err(format!("Invalid high or low price at bar {index}"));
                }
                digest.update(high.to_le_bytes());
                digest.update(low.to_le_bytes());
                channel.push(index, high, low, bar.close_e9)
            }
        })
    }
}

struct Rsi {
    period: i128,
    samples: i128,
    gain: i128,
    loss: i128,
    close: Option<i64>,
    zone: Option<RsiZone>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum RsiZone {
    Oversold,
    Between,
    Overbought,
}

impl Rsi {
    fn new(period: usize) -> Self {
        Self {
            period: period as i128,
            samples: 0,
            gain: 0,
            loss: 0,
            close: None,
            zone: None,
        }
    }

    fn push(&mut self, close: i64) -> Option<OrderSide> {
        // Extra precision keeps Wilder averages from rounding to zero on small moves.
        let change = (i128::from(close) - i128::from(self.close.replace(close)?)) * 1_000_000;
        let gain = change.max(0);
        let loss = (-change).max(0);
        if self.samples < self.period {
            self.samples += 1;
            self.gain += gain;
            self.loss += loss;
            if self.samples < self.period {
                return None;
            }
            self.gain /= self.period;
            self.loss /= self.period;
        } else {
            self.gain = (self.gain * (self.period - 1) + gain) / self.period;
            self.loss = (self.loss * (self.period - 1) + loss) / self.period;
        }
        // Compare the exact RSI ratio with 30 and 70. A flat series is neutral.
        let zone = if 7 * self.gain < 3 * self.loss {
            RsiZone::Oversold
        } else if 3 * self.gain > 7 * self.loss {
            RsiZone::Overbought
        } else {
            RsiZone::Between
        };
        match self.zone.replace(zone) {
            Some(RsiZone::Oversold) if zone != RsiZone::Oversold => Some(OrderSide::Buy),
            Some(RsiZone::Overbought) if zone != RsiZone::Overbought => Some(OrderSide::Sell),
            _ => None,
        }
    }
}

struct Donchian {
    period: usize,
    highs: VecDeque<(usize, i64)>,
    lows: VecDeque<(usize, i64)>,
}

impl Donchian {
    fn new(period: usize) -> Self {
        Self {
            period,
            highs: VecDeque::new(),
            lows: VecDeque::new(),
        }
    }

    fn push(&mut self, index: usize, high: i64, low: i64, close: i64) -> Option<OrderSide> {
        let first = index.saturating_sub(self.period);
        while self.highs.front().is_some_and(|&(i, _)| i < first) {
            self.highs.pop_front();
        }
        while self.lows.front().is_some_and(|&(i, _)| i < first) {
            self.lows.pop_front();
        }
        let side = match (self.highs.front(), self.lows.front()) {
            (Some(&(_, ceiling)), _) if index >= self.period && close > ceiling => {
                Some(OrderSide::Buy)
            }
            (_, Some(&(_, floor))) if index >= self.period && close < floor => {
                Some(OrderSide::Sell)
            }
            _ => None,
        };
        // Update the deques after comparing so the current bar cannot set its own threshold.
        while self.highs.back().is_some_and(|&(_, price)| price <= high) {
            self.highs.pop_back();
        }
        while self.lows.back().is_some_and(|&(_, price)| price >= low) {
            self.lows.pop_back();
        }
        self.highs.push_back((index, high));
        self.lows.push_back((index, low));
        side
    }
}

pub fn run_trial(bars: &[Bar], params: Params) -> Result<Outcome, String> {
    run_trial_until(bars, params, || false)?.ok_or_else(|| "Trial cancelled".into())
}

/// Return no outcome when cancellation is observed before the trial completes.
pub fn run_trial_until(
    bars: &[Bar],
    params: Params,
    cancelled: impl Fn() -> bool,
) -> Result<Option<Outcome>, String> {
    if params
        .strategy
        .lookback((params.fast, params.slow))
        .is_none_or(|n| n >= bars.len())
        || params.qty_e9 <= 0
        || params.qty_e9 > avalon_oms::RiskGate::default().max_order_qty_e9
        || params.capital_micros <= 0
        || params.fee_bps > 10_000
    {
        return Err("Invalid strategy periods, quantity, fee or starting capital".into());
    }
    let journal = OrderJournal::open(Path::new(":memory:"), JournalMode::PaperSim)
        .map_err(|e| e.to_string())?;
    let mut oms = LocalPaperOms::new(journal);
    let mut signal = Signal::new(params);
    let mut pending = None;
    let mut position = 0;
    let mut cash = i128::from(params.capital_micros);
    let mut equity = cash;
    let mut peak = cash;
    let mut drawdown = 0;
    let mut fills = Vec::new();
    let mut digest = Sha256::new();
    for (index, bar) in bars.iter().enumerate() {
        if cancelled() {
            return Ok(None);
        }
        if bar.open_e9 <= 0
            || bar.close_e9 <= 0
            || bar.close_ns <= bar.open_ns
            || (index > 0 && bar.open_ns < bars[index - 1].close_ns)
        {
            return Err(format!("Invalid price or time sequence at bar {index}"));
        }
        for field in [bar.open_ns, bar.close_ns, bar.open_e9, bar.close_e9] {
            digest.update(field.to_le_bytes());
        }
        if let Some((target, signal_ns)) = pending.take() {
            // Close the prior leg and open the new one through the ordinary paper risk gate.
            for delta in [-position, target].into_iter().filter(|q| *q != 0i64) {
                let side = if delta > 0 {
                    OrderSide::Buy
                } else {
                    OrderSide::Sell
                };
                let reduce_only = position != 0;
                let request = OrderRequest {
                    client_order_id: Uuid::from_u128(fills.len() as u128 + 1),
                    instrument_id: InstrumentId(1),
                    side,
                    order_type: OrderType::Market,
                    qty: QtyE9(delta.abs()),
                    limit_price: None,
                    reduce_only,
                    oco_group_id: None,
                };
                let record = oms
                    .submit_order_with_mark(
                        request,
                        BookState::Live,
                        false,
                        Some(PriceE9(bar.open_e9)),
                        TimestampNs(bar.open_ns),
                    )
                    .map_err(|e| e.to_string())?;
                let price = record.limit_price.ok_or("Missing simulated fill price")?;
                let notional = price
                    .notional_micros(record.filled_qty)
                    .map_err(|e| e.to_string())?
                    .0;
                let fee = notional * i128::from(params.fee_bps) / 10_000;
                cash -= i128::from(delta.signum()) * notional + fee;
                position = oms
                    .positions_snapshot()
                    .get(&1)
                    .copied()
                    .unwrap_or_default();
                fills.push(Fill {
                    signal_ns,
                    fill_ns: bar.open_ns,
                    side,
                    price_e9: price.0,
                    qty_e9: record.filled_qty.0,
                    fee_micros: fee.to_string(),
                    reduce_only,
                });
            }
        }
        equity = cash
            + PriceE9(bar.close_e9)
                .notional_micros(QtyE9(position))
                .map_err(|e| e.to_string())?
                .0;
        peak = peak.max(equity);
        drawdown = drawdown.max(peak - equity);
        if let Some(side) = signal.push(index, bar, &mut digest)? {
            let target = match side {
                OrderSide::Buy => params.qty_e9,
                OrderSide::Sell => -params.qty_e9,
            };
            if position != target {
                pending = Some((target, bar.close_ns));
            }
        }
    }
    Ok(Some(Outcome {
        model: params.strategy.model(),
        bars_sha256: format!("{:x}", digest.finalize()),
        params,
        realized: realized_report(&fills)?,
        fills,
        ending_position_e9: position,
        ending_equity_micros: equity.to_string(),
        max_close_drawdown_micros: drawdown.to_string(),
    }))
}
