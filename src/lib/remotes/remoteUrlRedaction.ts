// Detects the `***` placeholder that `redact_url_credentials`
// (src-tauri/src/redact.rs) puts in place of a credential before a remote URL
// reaches the frontend. Such text is for display only: saving it would overwrite
// the real URL. Imports nothing, so `remotes.ts` can use it without a cycle.

const REDACTED = "***";

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** Whether `raw` carries a redacted username, password or token query parameter.
 * Query keys mirror `TOKEN_QUERY_KEYS` in `src-tauri/src/redact/patterns.rs`,
 * which also match longer names such as `oauth_access_token`. */
export const isRedactedRemoteUrl = (raw: string): boolean => {
  const url = (raw ?? "").trim();
  const userinfo = url.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)@/i)?.[1];
  if (userinfo?.split(":").some((part) => decode(part) === REDACTED)) return true;
  return /(?:access|private)_token=\*\*\*(?=[&#\s]|$)/i.test(url);
};
