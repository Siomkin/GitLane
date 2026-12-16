//! The production `ureq`-backed transport and its bounded response reader.

use std::io::Read;
use std::time::{Duration, Instant};

use crate::num::u64_from_usize;

use super::redirect::{
    HttpOrigin, MAX_REDIRECTS, RedirectPolicy, is_redirect_status, resolve_location,
};
use super::transport::HttpTransport;
use super::types::{DEFAULT_RESPONSE_LIMIT, HttpError, HttpResponse, HttpResult};

/// Production [`HttpTransport`] backed by `ureq` (blocking, rustls). Blocking
/// fits GitLane's `blocking()` subprocess pattern — the whole sign-in runs on the
/// blocking pool — so there is no async runtime to bridge.
pub struct UreqTransport {
    agent: ureq::Agent,
    timeout: Duration,
    redirect_policy: RedirectPolicy,
}

impl Default for UreqTransport {
    fn default() -> Self {
        Self::new()
    }
}

impl UreqTransport {
    pub fn new() -> Self {
        Self::with_timeout(Duration::from_secs(30))
    }

    /// Construct a transport with a custom per-request global timeout.
    pub fn with_timeout(timeout: Duration) -> Self {
        Self::with_policy(timeout, RedirectPolicy::GetSameOriginAuth)
    }

    /// Construct an unauthenticated probe transport that refuses cross-origin
    /// redirects so an arbitrary host cannot redirect a probe to another server.
    pub fn for_probe(timeout: Duration) -> Self {
        Self::with_policy(timeout, RedirectPolicy::SameOriginOnly)
    }

    fn with_policy(timeout: Duration, redirect_policy: RedirectPolicy) -> Self {
        // Disable ureq's built-in redirect following so this transport owns the
        // exact `(scheme, host, port)` origin check (ureq's `SameHost` ignores
        // ports and downgrades POST/PATCH 301/302/303 responses into GET).
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(timeout))
            .user_agent("GitLane")
            .http_status_as_error(false)
            .max_redirects(0)
            .redirect_auth_headers(ureq::config::RedirectAuthHeaders::Never)
            .build()
            .into();
        Self {
            agent,
            timeout,
            redirect_policy,
        }
    }
}

impl HttpTransport for UreqTransport {
    fn post_form(&self, url: &str, form: &[(&str, &str)], headers: &[(&str, &str)]) -> HttpResult {
        self.post_form_with_limit(url, form, headers, DEFAULT_RESPONSE_LIMIT)
    }

    fn post_form_with_limit(
        &self,
        url: &str,
        form: &[(&str, &str)],
        headers: &[(&str, &str)],
        max_bytes: usize,
    ) -> HttpResult {
        let mut req = self.agent.post(url);
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        finish_mutation("POST", req.send_form(form.iter().copied()), max_bytes)
    }

    fn put_form(&self, url: &str, form: &[(&str, &str)], headers: &[(&str, &str)]) -> HttpResult {
        self.put_form_with_limit(url, form, headers, DEFAULT_RESPONSE_LIMIT)
    }

    fn put_form_with_limit(
        &self,
        url: &str,
        form: &[(&str, &str)],
        headers: &[(&str, &str)],
        max_bytes: usize,
    ) -> HttpResult {
        let mut req = self.agent.put(url);
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        finish_mutation("PUT", req.send_form(form.iter().copied()), max_bytes)
    }

    fn post_json(&self, url: &str, body: &str, headers: &[(&str, &str)]) -> HttpResult {
        self.post_json_with_limit(url, body, headers, DEFAULT_RESPONSE_LIMIT)
    }

    fn post_json_with_limit(
        &self,
        url: &str,
        body: &str,
        headers: &[(&str, &str)],
        max_bytes: usize,
    ) -> HttpResult {
        let mut req = self
            .agent
            .post(url)
            .header("Content-Type", "application/json");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        finish_mutation("POST", req.send(body), max_bytes)
    }

    fn patch_json(&self, url: &str, body: &str, headers: &[(&str, &str)]) -> HttpResult {
        self.patch_json_with_limit(url, body, headers, DEFAULT_RESPONSE_LIMIT)
    }

    fn patch_json_with_limit(
        &self,
        url: &str,
        body: &str,
        headers: &[(&str, &str)],
        max_bytes: usize,
    ) -> HttpResult {
        let mut req = self
            .agent
            .patch(url)
            .header("Content-Type", "application/json");
        for (k, v) in headers {
            req = req.header(*k, *v);
        }
        finish_mutation("PATCH", req.send(body), max_bytes)
    }

    fn get(&self, url: &str, headers: &[(&str, &str)]) -> HttpResult {
        self.get_with_limit(url, headers, DEFAULT_RESPONSE_LIMIT)
    }

    fn get_with_limit(&self, url: &str, headers: &[(&str, &str)], max_bytes: usize) -> HttpResult {
        let initial_origin = HttpOrigin::parse(url)?;
        let deadline = Instant::now().checked_add(self.timeout);
        let mut current_url = url.to_string();
        let mut send_auth = true;

        for hop in 0..=MAX_REDIRECTS {
            let remaining = match deadline {
                Some(dl) => dl.checked_duration_since(Instant::now()).ok_or_else(|| {
                    HttpError::Transport(
                        "Network error contacting the provider: request timed out".into(),
                    )
                })?,
                None => self.timeout,
            };
            let mut req = self
                .agent
                .get(&current_url)
                .config()
                .timeout_global(Some(remaining))
                .build();
            for (k, v) in headers {
                if !send_auth && k.eq_ignore_ascii_case("authorization") {
                    continue;
                }
                req = req.header(*k, *v);
            }

            let resp = match req.call() {
                Ok(resp) => resp,
                Err(err) => {
                    return Err(HttpError::Transport(format!(
                        "Network error contacting the provider: {err}"
                    )));
                }
            };

            let status = resp.status().as_u16();
            if is_redirect_status(status)
                && let Some(location) = resp.headers().get("location").and_then(|v| v.to_str().ok())
            {
                let next_url = resolve_location(&current_url, location)?;
                let next_origin = HttpOrigin::parse(&next_url)?;
                let same_origin = next_origin == initial_origin;

                if self.redirect_policy == RedirectPolicy::SameOriginOnly && !same_origin {
                    return read_response(resp, max_bytes);
                }
                if hop == MAX_REDIRECTS {
                    return Err(HttpError::Transport(
                        "Network error contacting the provider: too many redirects".into(),
                    ));
                }
                if !same_origin {
                    send_auth = false;
                }
                current_url = next_url;
                continue;
            }

            return read_response(resp, max_bytes);
        }

        Err(HttpError::Transport(
            "Network error contacting the provider: too many redirects".into(),
        ))
    }
}

/// Fold a mutating `ureq` result into an [`HttpResponse`]. Redirected writes
/// fail explicitly instead of silently converting into `GET` requests.
fn finish_mutation(
    method: &'static str,
    result: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
    max_bytes: usize,
) -> HttpResult {
    match result {
        Ok(resp) => {
            let status = resp.status().as_u16();
            if is_redirect_status(status) {
                return Err(HttpError::Transport(format!(
                    "The server redirected this {method} request (HTTP {status}). Check that the remote Web URL uses the final scheme and host."
                )));
            }
            read_response(resp, max_bytes)
        }
        Err(err) => Err(HttpError::Transport(format!(
            "Network error contacting the provider: {err}"
        ))),
    }
}

fn read_response(mut resp: ureq::http::Response<ureq::Body>, max_bytes: usize) -> HttpResult {
    let status = resp.status().as_u16();
    let headers: Vec<(String, String)> = resp
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            let val = value.to_str().ok()?;
            Some((name.as_str().to_ascii_lowercase(), val.to_string()))
        })
        .collect();
    let body = read_bounded(resp.body_mut().as_reader(), max_bytes)?;
    Ok(HttpResponse {
        status,
        headers,
        body,
    })
}

fn read_bounded(mut reader: impl Read, max_bytes: usize) -> Result<String, HttpError> {
    let probe_limit = max_bytes.saturating_add(1);
    let mut bytes = Vec::with_capacity(probe_limit.min(1024 * 1024));
    reader
        .by_ref()
        .take(u64_from_usize(probe_limit))
        .read_to_end(&mut bytes)
        .map_err(|err| HttpError::Transport(format!("failed to read provider response: {err}")))?;
    if bytes.len() > max_bytes {
        return Err(HttpError::ResponseTooLarge { limit: max_bytes });
    }
    String::from_utf8(bytes)
        .map_err(|_| HttpError::Transport("provider returned a non-UTF-8 response".to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader, Cursor, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;

    fn read_http_request(stream: &mut std::net::TcpStream) -> (String, Vec<String>) {
        let mut reader = BufReader::new(stream.try_clone().unwrap());
        let mut first = String::new();
        reader.read_line(&mut first).unwrap();
        let mut headers = Vec::new();
        loop {
            let mut line = String::new();
            reader.read_line(&mut line).unwrap();
            if line == "\r\n" || line == "\n" || line.is_empty() {
                break;
            }
            headers.push(line.trim().to_string());
        }
        (first.trim().to_string(), headers)
    }

    type RecordedRequests = Arc<Mutex<Vec<(String, Vec<String>)>>>;

    fn spawn_server(responses: Vec<String>) -> (u16, RecordedRequests, thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let seen_clone = Arc::clone(&seen);
        let handle = thread::spawn(move || {
            for response in responses {
                let (mut stream, _) = listener.accept().unwrap();
                let req = read_http_request(&mut stream);
                seen_clone.lock().unwrap().push(req);
                stream.write_all(response.as_bytes()).unwrap();
                stream.flush().unwrap();
            }
        });
        (port, seen, handle)
    }

    #[test]
    fn bounded_reader_accepts_the_limit_and_rejects_the_next_byte() {
        assert_eq!(
            read_bounded(Cursor::new(b"1234"), 4).expect("exact limit"),
            "1234"
        );
        assert_eq!(
            read_bounded(Cursor::new(b"12345"), 4),
            Err(HttpError::ResponseTooLarge { limit: 4 })
        );
    }

    #[test]
    fn bounded_reader_rejects_non_utf8_instead_of_returning_an_empty_success() {
        let result = read_bounded(Cursor::new([0xff, 0xfe]), 4);
        assert!(matches!(result, Err(HttpError::Transport(_))));
    }

    #[test]
    fn get_preserves_authorization_on_same_origin_redirect_only() {
        let (port, seen, handle) = spawn_server(vec![
            "HTTP/1.1 302 Found\r\nLocation: /final\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into(),
            "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".into(),
        ]);
        let transport = UreqTransport::with_timeout(Duration::from_secs(5));
        let resp = transport
            .get(
                &format!("http://127.0.0.1:{port}/start"),
                &[("Authorization", "token secret-123")],
            )
            .unwrap();
        handle.join().unwrap();
        assert_eq!(resp.status, 200);
        assert_eq!(resp.body, "ok");

        let recorded = seen.lock().unwrap();
        assert_eq!(recorded.len(), 2);
        assert!(
            recorded[1]
                .1
                .iter()
                .any(|h| h.eq_ignore_ascii_case("authorization: token secret-123")),
            "same-origin redirect must preserve Authorization: {:?}",
            recorded[1].1
        );
    }

    #[test]
    fn get_strips_authorization_on_cross_port_redirect() {
        let (port_b, seen_b, handle_b) = spawn_server(vec![
            "HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok".into(),
        ]);
        let (port_a, _seen_a, handle_a) = spawn_server(vec![format!(
            "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:{port_b}/steal\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        )]);

        let transport = UreqTransport::with_timeout(Duration::from_secs(5));
        let resp = transport
            .get(
                &format!("http://127.0.0.1:{port_a}/start"),
                &[("Authorization", "token secret-123")],
            )
            .unwrap();
        handle_a.join().unwrap();
        handle_b.join().unwrap();
        assert_eq!(resp.status, 200);

        let recorded_b = seen_b.lock().unwrap();
        assert_eq!(recorded_b.len(), 1);
        assert!(
            recorded_b[0]
                .1
                .iter()
                .all(|h| !h.to_ascii_lowercase().starts_with("authorization:")),
            "cross-port redirect must strip Authorization: {:?}",
            recorded_b[0].1
        );
    }

    #[test]
    fn probe_transport_stops_on_cross_port_redirect() {
        let (port_a, seen_a, handle_a) = spawn_server(vec![
            "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:9/api/v1/version\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into(),
        ]);
        let transport = UreqTransport::for_probe(Duration::from_secs(5));
        let resp = transport
            .get(&format!("http://127.0.0.1:{port_a}/api/v1/version"), &[])
            .unwrap();
        handle_a.join().unwrap();
        assert_eq!(resp.status, 302);
        assert_eq!(seen_a.lock().unwrap().len(), 1);
    }

    #[test]
    fn post_and_patch_fail_explicitly_on_redirect_instead_of_becoming_get() {
        let (port, seen, handle) = spawn_server(vec![
            "HTTP/1.1 301 Moved Permanently\r\nLocation: /other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into(),
            "HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".into(),
        ]);
        let transport = UreqTransport::with_timeout(Duration::from_secs(5));

        let post_err = transport
            .post_json(&format!("http://127.0.0.1:{port}/reviews"), "{}", &[])
            .unwrap_err();
        assert!(
            post_err
                .to_string()
                .contains("redirected this POST request"),
            "unexpected error: {post_err}"
        );

        let patch_err = transport
            .patch_json(&format!("http://127.0.0.1:{port}/pulls/7"), "{}", &[])
            .unwrap_err();
        assert!(
            patch_err
                .to_string()
                .contains("redirected this PATCH request"),
            "unexpected error: {patch_err}"
        );

        handle.join().unwrap();
        assert_eq!(
            seen.lock().unwrap().len(),
            2,
            "redirect target must never be requested via GET"
        );
    }

    #[test]
    fn preserves_pagination_response_headers() {
        let (port, _seen, handle) = spawn_server(vec![
            "HTTP/1.1 200 OK\r\nLink: <http://127.0.0.1/api/v1/pulls/1/reviews?page=2>; rel=\"next\"\r\nX-Total-Count: 42\r\nContent-Length: 2\r\nConnection: close\r\n\r\n[]".into(),
        ]);
        let transport = UreqTransport::with_timeout(Duration::from_secs(5));
        let resp = transport
            .get(&format!("http://127.0.0.1:{port}/reviews"), &[])
            .unwrap();
        handle.join().unwrap();
        assert_eq!(resp.status, 200);
        assert_eq!(
            resp.header("link"),
            Some("<http://127.0.0.1/api/v1/pulls/1/reviews?page=2>; rel=\"next\"")
        );
        assert_eq!(resp.header("X-Total-Count"), Some("42"));
    }
}
