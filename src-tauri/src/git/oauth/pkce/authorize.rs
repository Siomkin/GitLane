//! The loopback redirect URI and the authorize URL the browser is sent to.

use crate::percent::encode_component;

/// The loopback redirect URI for a bound port.
pub fn redirect_uri(port: u16) -> String {
    format!("http://127.0.0.1:{port}/callback")
}

/// Build the authorize URL the browser is sent to.
pub fn build_authorize_url(
    authorize_endpoint: &str,
    client_id: &str,
    redirect_uri: &str,
    scopes: &str,
    state: &str,
    challenge: &str,
) -> String {
    format!(
        "{authorize_endpoint}?client_id={}&response_type=code&redirect_uri={}&state={}&code_challenge={}&code_challenge_method=S256&scope={}",
        encode_component(client_id),
        encode_component(redirect_uri),
        encode_component(state),
        encode_component(challenge),
        encode_component(scopes),
    )
}
