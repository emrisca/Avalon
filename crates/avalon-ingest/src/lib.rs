pub mod classifier;
pub mod continuous_futures;
pub mod dispatcher;
pub mod edgar;
pub mod email_alert;
pub mod fred;
pub mod live_feed;
pub mod parsers;
pub mod phone_alert;
pub mod vest_rest;
pub mod ws_client;

pub use classifier::SideClassifier;
pub use continuous_futures::{
    ContinuousRollRule, ContinuousSymbolSpec, ContractBar, ContractSegment, RollAdjustmentMode,
    RollMarker, parse_continuous_symbol, stitch_continuous_futures,
};
pub use dispatcher::{
    CoreEventDispatcher, DEFAULT_RING_CAP, ProviderIngress, ProviderRing, SyntheticSimProvider,
};
pub use edgar::{
    DEFAULT_EDGAR_FORMS, EDGAR_SUBMISSIONS_BASE, EDGAR_USER_AGENT, EdgarFiling,
    fetch_edgar_filings, format_cik_10, parse_edgar_submissions_json,
};
pub use email_alert::{
    AlertEmailConfig, AlertEmailPayload, AlertEmailSendResult, EmailProviderKind,
    RESEND_EMAILS_URL, dispatch_alert_email, format_alert_email, load_alert_email_config,
    save_alert_email_config,
};
pub use fred::{
    FRED_CSV_BASE_URL, FRED_PROVENANCE_LABEL, FredObservation, FredSeriesResult, fred_cache_path,
    load_or_fetch_fred_series, parse_fred_csv, parse_fred_symbol,
};
pub use live_feed::{
    COINBASE_ADV_TRADE_WS_URL, DEFAULT_LIVE_EVENT_CAP, FeedSource, KRAKEN_WS_V2_URL,
    LIVE_CRYPTO_CANONICAL_SYMBOLS, LiveFeedConfig, LiveFeedHandle, LiveFeedStatusSnapshot,
    LiveL2Snapshot, LiveMarketEvent, LiveOhlcBar, VEST_WS_SERVER_HEADER, VEST_WS_SERVER_VALUE,
    VEST_WS_URL,
};
pub use parsers::{ParseError, kraken_book_crc32, parse_coinbase_trade, parse_kraken_trade};
pub use phone_alert::{
    AlertPhoneConfig, AlertPhonePayload, AlertPhoneSendResult, DEFAULT_NTFY_SERVER_URL,
    PUSHOVER_MESSAGES_URL, PhoneProviderKind, PreparedPhoneRequest, TELEGRAM_API_BASE_URL,
    build_phone_request, dispatch_alert_phone, dispatch_alert_phone_async, format_alert_phone,
    load_alert_phone_config, save_alert_phone_config,
};
pub use vest_rest::{
    HttpJsonResponse, VEST_API_GATEWAY_BASE, VEST_REST_SERVER_HEADER, VEST_REST_SERVER_VALUE,
    VEST_REST_V2_BASE, build_vest_klines_query, fetch_vest_rest_json, http_json_request,
    http_json_request_blocking, to_vest_wire_symbol,
};
pub use ws_client::{
    FaultEvent, VenueProtocol, WsIngestError, WsSessionStats, json_exact_decimal_str,
    parse_rfc3339_utc_ns, run_resilient_ws_session, run_resilient_ws_session_with_subscribe,
};

#[cfg(test)]
mod tests {
    use super::*;
    use avalon_core::{
        AggressorSide, BookState, InstrumentId, PriceE9, ProvenanceTier, TimestampNs,
    };

    #[test]
    fn coinbase_inverts_maker_side_to_taker_side() {
        let tick = parse_coinbase_trade(
            InstrumentId(1),
            Some(10),
            10,
            TimestampNs(1_000),
            "95000.50",
            "0.25",
            "BUY", // maker was BUY -> taker/aggressor MUST be Sell
        )
        .unwrap();
        assert_eq!(tick.aggressor_side(), AggressorSide::Sell);
        assert_eq!(tick.tier(), ProvenanceTier::ExactTickAggr);

        let gap = parse_coinbase_trade(
            InstrumentId(1),
            Some(11),
            13,
            TimestampNs(2_000),
            "95000.50",
            "0.25",
            "SELL",
        );
        assert_eq!(
            gap,
            Err(ParseError::SequenceGap {
                expected: 11,
                actual: 13
            })
        );
    }

    #[test]
    fn ring_saturation_never_blocks_and_emits_stale_status() {
        let ring = ProviderRing::with_capacity(2);
        let mut ingress = ProviderIngress::new(ring.producer);
        let mut sim =
            SyntheticSimProvider::new(InstrumentId(1), 42, 100_000_000_000, 10_000_000, 0);

        assert!(ingress.try_push(sim.next_tick()).is_none());
        assert!(ingress.try_push(sim.next_tick()).is_none());
        let status = ingress
            .try_push(sim.next_tick())
            .expect("3rd push on cap-2 ring must emit Stale status");
        assert_eq!(status.book_state, BookState::Stale as u8);
        assert_eq!(status.dropped_total, 1);
        assert_eq!(ingress.book_state(), BookState::Stale);
    }

    #[test]
    fn lee_ready_and_tick_rule_classifier() {
        let mut c = SideClassifier::default();
        let (s1, t1) = c.classify(PriceE9(101), Some(PriceE9(99)), Some(PriceE9(101)));
        assert_eq!(
            (s1, t1),
            (AggressorSide::Buy, ProvenanceTier::EstimatedL1Quote)
        );

        let (s2, t2) = c.classify(PriceE9(100), None, None);
        assert_eq!(
            (s2, t2),
            (AggressorSide::Sell, ProvenanceTier::EstimatedTickRule)
        );
    }

    #[test]
    fn dispatcher_routes_to_storage_ring() {
        let p_ring = ProviderRing::with_capacity(16);
        let s_ring = ProviderRing::with_capacity(16);
        let mut ingress = ProviderIngress::new(p_ring.producer);
        let mut sim =
            SyntheticSimProvider::new(InstrumentId(1), 7, 50_000_000_000, 10_000_000, 1_000);
        for _ in 0..5 {
            assert!(ingress.try_push(sim.next_tick()).is_none());
        }
        let mut disp = CoreEventDispatcher::new(vec![p_ring.consumer], s_ring.producer);
        let mut seen = 0;
        let drained = disp.poll_all(|_| seen += 1);
        assert_eq!(drained, 5);
        assert_eq!(seen, 5);
        assert_eq!(disp.storage_dropped(), 0);
        let mut s_rx = s_ring.consumer;
        let mut stored = 0;
        while s_rx.pop().is_ok() {
            stored += 1;
        }
        assert_eq!(stored, 5);
    }
}
