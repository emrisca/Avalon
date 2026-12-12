import { UiButton } from "@avalon/ui-chrome";
import type { OpenPosition } from "../../types/mcpt";
import { duration, price, signed, strategyName, tone } from "./live-client";

export function OpenPositionsTable({
  positions,
  loading,
}: {
  positions: OpenPosition[];
  loading: boolean;
}) {
  return (
    <section className="ql-card live-card">
      <header>
        <h2>Open Positions ({positions.length})</h2>
      </header>
      {positions.length ? (
        <div className="live-scroll">
          <table className="live-table" aria-label="Open paper positions">
            <thead>
              <tr>
                {[
                  "Symbol",
                  "Strategy",
                  "Side",
                  "Entry → Now",
                  "SL / TP",
                  "uPnL (R / %)",
                  "MFE / MAE",
                  "Hold",
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positions.map((position) => (
                <tr key={position.id}>
                  <td>
                    <UiButton
                      size="xs"
                      title="View on Chart"
                      onClick={() =>
                        window.dispatchEvent(
                          new CustomEvent("inspect-chart", {
                            detail: {paper:position},
                          }),
                        )
                      }
                    >
                      {position.symbol} ↗
                    </UiButton>
                  </td>
                  <td title={position.strategy}>
                    {strategyName(position.strategy)}
                  </td>
                  <td>
                    <span
                      className={`live-chip ${position.side === "LONG" ? "ql-pass" : "ql-fail"}`}
                    >
                      {position.side}
                    </span>
                  </td>
                  <td
                    title={
                      position.current_price_ts
                        ? new Date(
                            position.current_price_ts * 1000,
                          ).toISOString()
                        : undefined
                    }
                  >
                    {price(position.entry_price)} →{" "}
                    {price(position.current_price)}
                  </td>
                  <td>
                    {price(position.stop_loss)} / {price(position.take_profit)}
                    {position.stop_loss != null &&
                      position.current_price != null &&
                      position.take_profit != null &&
                      position.take_profit !== position.stop_loss && (
                        <progress
                          style={{ display: "block", width: 80 }}
                          max={1}
                          value={Math.min(
                            1,
                            Math.max(
                              0,
                              (position.current_price - position.stop_loss) /
                                (position.take_profit - position.stop_loss),
                            ),
                          )}
                        />
                      )}
                  </td>
                  <td className={tone(position.unrealized_r)}>
                    {signed(position.unrealized_r, "R")} /{" "}
                    {signed(position.unrealized_pnl_pct, "%")}
                  </td>
                  <td>
                    {signed(position.mfe_pct, "%")} /{" "}
                    {signed(position.mae_pct, "%")}
                  </td>
                  <td>{duration(position.hold_seconds)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="ql-empty">
          {loading
            ? "Loading open positions…"
            : "No open positions — monitoring live feeds"}
        </div>
      )}
    </section>
  );
}
