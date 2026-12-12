import { useState } from "react";
import { SettingsCogIcon, UiButton, UiInput } from "@avalon/ui-chrome";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { message, parseLiveUrl, type LiveConnection } from "./live-client";

type ConnectionProps = {
  connection: LiveConnection;
  onConnect: (connection: LiveConnection) => void;
};

export function LiveConnectionForm({ connection, onConnect }: ConnectionProps) {
  const [url, setUrl] = useState(connection.url);
  const [token, setToken] = useState(connection.token);
  const [error, setError] = useState("");
  return <form className="live-connection-form" onSubmit={event => {
    event.preventDefault();
    try {
      onConnect({ url: parseLiveUrl(url), token: token.trim() });
      setError("");
    } catch (cause) {
      setError(message(cause));
    }
  }}>
    <label>Compaq API URL<UiInput required type="url" value={url} onChange={event => setUrl(event.target.value)} /></label>
    <label>Bearer token (optional)<UiInput type="password" autoComplete="off" value={token}
      onChange={event => setToken(event.target.value)} /></label>
    {error && <span className="ql-fail" role="alert">{error}</span>}
    <UiButton type="submit" variant="default" className="ql-primary">Connect</UiButton>
  </form>;
}

export function LiveConnectionPopover({ connection, onConnect, compact = false }: ConnectionProps & { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger className={compact ? "live-connect-gear" : "live-connect-trigger"} aria-label="Live Desk connection">
      <SettingsCogIcon className="h-3.5 w-3.5" />{!compact && "Connection"}
    </PopoverTrigger>
    <PopoverContent className="live-connection-popover" align="end" sideOffset={8}>
      <PopoverTitle>Connection</PopoverTitle>
      <LiveConnectionForm key={connection.url} connection={connection} onConnect={value => { onConnect(value); setOpen(false); }} />
    </PopoverContent>
  </Popover>;
}

export function CompaqStatusPill({ count, connection, onConnect }: ConnectionProps & { count: number | null }) {
  return <div className="live-status-group">
    <span className="ql-server-status" data-online={count !== null}>
      <span aria-hidden="true" />{count === null ? "Compaq Offline" : `Compaq · ${count} live`}
    </span>
    <LiveConnectionPopover compact connection={connection} onConnect={onConnect} />
  </div>;
}
