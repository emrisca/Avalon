//! Versioned visual output at the study boundary. Financial execution never consumes this type.
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::{BTreeMap, HashSet};

pub const STUDY_GAP_I64: i64 = i64::MIN;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum StudyValue {
    Gap,
    Number(f64),
}

const NAN: &str = "__AVALON_NAN__";
const POS_INF: &str = "__AVALON_POS_INF__";
const NEG_INF: &str = "__AVALON_NEG_INF__";
const NA: &str = "__AVALON_NA__";

impl Serialize for StudyValue {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Gap => serializer.serialize_none(),
            Self::Number(n) if n.is_nan() => serializer.serialize_str(NAN),
            Self::Number(n) if *n == f64::INFINITY => serializer.serialize_str(POS_INF),
            Self::Number(n) if *n == f64::NEG_INFINITY => serializer.serialize_str(NEG_INF),
            Self::Number(n) => serializer.serialize_f64(*n),
        }
    }
}

enum Scalar {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
}

impl<'de> Deserialize<'de> for Scalar {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        use serde::de::{Error, MapAccess, Visitor, value::MapAccessDeserializer};

        struct ScalarVisitor;
        impl<'de> Visitor<'de> for ScalarVisitor {
            type Value = Scalar;
            fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                f.write_str("a scalar study value")
            }
            fn visit_unit<E: Error>(self) -> Result<Scalar, E> {
                Ok(Scalar::Null)
            }
            fn visit_none<E: Error>(self) -> Result<Scalar, E> {
                Ok(Scalar::Null)
            }
            fn visit_bool<E: Error>(self, value: bool) -> Result<Scalar, E> {
                Ok(Scalar::Bool(value))
            }
            fn visit_i64<E: Error>(self, value: i64) -> Result<Scalar, E> {
                Ok(Scalar::Number(value as f64))
            }
            fn visit_u64<E: Error>(self, value: u64) -> Result<Scalar, E> {
                Ok(Scalar::Number(value as f64))
            }
            fn visit_f64<E: Error>(self, value: f64) -> Result<Scalar, E> {
                Ok(Scalar::Number(value))
            }
            fn visit_str<E: Error>(self, value: &str) -> Result<Scalar, E> {
                Ok(Scalar::Text(value.to_owned()))
            }
            fn visit_map<M: MapAccess<'de>>(self, map: M) -> Result<Scalar, M::Error> {
                // serde_json's arbitrary_precision feature presents decimal tokens as a number map.
                let number = serde_json::Number::deserialize(MapAccessDeserializer::new(map))?;
                number
                    .as_f64()
                    .map(Scalar::Number)
                    .ok_or_else(|| Error::custom("study number outside range"))
            }
        }
        deserializer.deserialize_any(ScalarVisitor)
    }
}

impl<'de> Deserialize<'de> for StudyValue {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match Scalar::deserialize(deserializer)? {
            Scalar::Null => Ok(Self::Gap),
            Scalar::Number(n) => Ok(Self::Number(n)),
            Scalar::Text(s) => match s.as_str() {
                NA => Ok(Self::Gap),
                NAN => Ok(Self::Number(f64::NAN)),
                POS_INF => Ok(Self::Number(f64::INFINITY)),
                NEG_INF => Ok(Self::Number(f64::NEG_INFINITY)),
                _ => Err(serde::de::Error::custom("unknown study sample sentinel")),
            },
            Scalar::Bool(_) => Err(serde::de::Error::custom("study samples must be numeric")),
        }
    }
}

impl StudyValue {
    pub fn finite(self) -> Option<f64> {
        match self {
            Self::Number(n) if n.is_finite() => Some(n),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum StudyRuntime {
    Native,
    Wasm,
    Luau,
    PineSidecar,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyMeta {
    pub id: String,
    pub title: String,
    pub short_title: Option<String>,
    pub overlay: bool,
    pub precision: Option<u8>,
    pub runtime: StudyRuntime,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(untagged)]
pub enum InputValue {
    Bool(bool),
    Number(f64),
    Text(String),
}

impl<'de> Deserialize<'de> for InputValue {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match Scalar::deserialize(deserializer)? {
            Scalar::Bool(value) => Ok(Self::Bool(value)),
            Scalar::Number(value) if value.is_finite() => Ok(Self::Number(value)),
            Scalar::Text(value) => Ok(Self::Text(value)),
            _ => Err(serde::de::Error::custom(
                "study input must be a finite number, boolean or string",
            )),
        }
    }
}

pub type StudyInputs = BTreeMap<String, InputValue>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum InputKind {
    Int,
    Float,
    Bool,
    String,
    Source,
    Color,
    Session,
    Timeframe,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyInput {
    pub id: String,
    pub label: String,
    pub kind: InputKind,
    pub default: InputValue,
    pub group: Option<String>,
    pub tooltip: Option<String>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub step: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<InputValue>,
}

impl StudyInput {
    pub fn accepts(&self, candidate: &InputValue) -> bool {
        if !self.options.is_empty() && !self.options.contains(candidate) {
            return false;
        }
        match (self.kind, candidate) {
            (InputKind::Bool, InputValue::Bool(_)) => true,
            (kind @ (InputKind::Int | InputKind::Float), InputValue::Number(n)) => {
                n.is_finite()
                    && (kind != InputKind::Int || n.fract() == 0.0)
                    && self.min.is_none_or(|min| *n >= min)
                    && self.max.is_none_or(|max| *n <= max)
            }
            (
                InputKind::String
                | InputKind::Source
                | InputKind::Color
                | InputKind::Session
                | InputKind::Timeframe,
                InputValue::Text(_),
            ) => true,
            _ => false,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PlotKind {
    Line,
    Histogram,
    Columns,
    Area,
    Stepline,
    Circles,
    Cross,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyMarker {
    pub time: i64,
    pub value: StudyValue,
    pub color: Option<String>,
    pub text: Option<String>,
    pub shape: Option<MarkerShape>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MarkerShape {
    Circle,
    Square,
    TriangleUp,
    TriangleDown,
    Cross,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyPlot {
    pub id: String,
    pub title: String,
    pub kind: PlotKind,
    pub values: Vec<StudyValue>,
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub colors: Vec<Option<String>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub markers: Vec<StudyMarker>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FillBand {
    pub plot_a: Option<String>,
    pub plot_b: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub points: Vec<StudyFillPoint>,
    pub color: String,
    pub opacity: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyFillPoint {
    pub time: i64,
    pub a: StudyValue,
    pub b: StudyValue,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LinePattern {
    Solid,
    Dashed,
    Dotted,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyHline {
    pub id: String,
    pub price: StudyValue,
    pub title: String,
    pub color: String,
    pub style: LinePattern,
    pub width: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyPoint {
    pub time: i64,
    pub price: StudyValue,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StudyDrawing {
    Line {
        from: StudyPoint,
        to: StudyPoint,
        color: String,
    },
    Box {
        from: StudyPoint,
        to: StudyPoint,
        color: String,
        fill: Option<String>,
    },
    Label {
        at: StudyPoint,
        text: String,
        color: String,
    },
    Polyline {
        points: Vec<StudyPoint>,
        color: String,
    },
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TablePosition {
    TopLeft,
    TopRight,
    BottomLeft,
    BottomRight,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TableCell {
    pub text: String,
    pub color: Option<String>,
    pub background: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyTable {
    pub position: TablePosition,
    pub rows: Vec<Vec<TableCell>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrategyPosition {
    pub side: String,
    pub quantity: StudyValue,
    pub entry: StudyPoint,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StrategyTrade {
    pub position: StrategyPosition,
    pub exit: StudyPoint,
    pub pnl: StudyValue,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StrategyState {
    pub equity_curve: Vec<StudyPoint>,
    pub closed_trades: Vec<StrategyTrade>,
    pub open_position: Option<StrategyPosition>,
    pub metrics: BTreeMap<String, StudyValue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyVisualArtifact {
    pub version: u8,
    pub meta: StudyMeta,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bar_times: Vec<i64>,
    #[serde(default)]
    pub inputs: Vec<StudyInput>,
    #[serde(default)]
    pub plots: Vec<StudyPlot>,
    #[serde(default)]
    pub fill_bands: Vec<FillBand>,
    #[serde(default)]
    pub hlines: Vec<StudyHline>,
    #[serde(default)]
    pub bar_colors: Vec<Option<String>>,
    #[serde(default)]
    pub drawings: Vec<StudyDrawing>,
    #[serde(default)]
    pub tables: Vec<StudyTable>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub strategy_state: Option<StrategyState>,
}

impl StudyVisualArtifact {
    pub fn new(meta: StudyMeta, bar_times: Vec<i64>) -> Self {
        Self {
            version: 1,
            meta,
            bar_times,
            inputs: vec![],
            plots: vec![],
            fill_bands: vec![],
            hlines: vec![],
            bar_colors: vec![],
            drawings: vec![],
            tables: vec![],
            strategy_state: None,
        }
    }

    pub fn validate(&self, bars: usize) -> Result<(), String> {
        if self.version != 1
            || self.meta.id.is_empty()
            || self.meta.precision.is_some_and(|n| n > 9)
        {
            return Err("Invalid study artifact metadata".into());
        }
        let count = if self.bar_times.is_empty() {
            bars
        } else {
            self.bar_times.len()
        };
        if count > bars
            || self.bar_times.windows(2).any(|pair| pair[0] >= pair[1])
            || (!self.bar_colors.is_empty() && self.bar_colors.len() != count)
        {
            return Err("Invalid study artifact time or candle color series".into());
        }
        let mut ids = HashSet::new();
        for input in &self.inputs {
            if input.id.is_empty()
                || !ids.insert(&input.id)
                || !input.accepts(&input.default)
                || input.step.is_some_and(|step| step <= 0.0)
            {
                return Err(format!("Invalid study input {}", input.id));
            }
        }
        ids.clear();
        for plot in &self.plots {
            if plot.id.is_empty()
                || !ids.insert(&plot.id)
                || plot.values.len() > count
                || (!plot.colors.is_empty() && plot.colors.len() != plot.values.len())
            {
                return Err(format!("Invalid study plot {}", plot.id));
            }
        }
        for line in &self.hlines {
            if line.id.is_empty()
                || !ids.insert(&line.id)
                || line.price.finite().is_none()
                || !(1..=4).contains(&line.width)
            {
                return Err(format!("Invalid study horizontal line {}", line.id));
            }
        }
        if self.fill_bands.iter().any(|band| {
            let valid_source = match (&band.plot_a, &band.plot_b) {
                (Some(a), Some(b)) => band.points.is_empty() && ids.contains(a) && ids.contains(b),
                (None, None) => {
                    !band.points.is_empty()
                        && band
                            .points
                            .windows(2)
                            .all(|pair| pair[0].time < pair[1].time)
                }
                _ => false,
            };
            !valid_source || !(0.0..=1.0).contains(&band.opacity)
        }) {
            return Err("Invalid study fill band".into());
        }
        Ok(())
    }
}
