# System dependencies for the Linux WebDriver smoke (tauri-driver drives
# WebKitWebDriver; macOS has no WebKit driver, so this runs in Linux only).
# The image holds tools only. e2e/run-smoke.sh copies the source in at run time.
FROM debian:bookworm-slim

ARG RUST_TOOLCHAIN

ENV RUSTUP_HOME=/usr/local/rustup \
    CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:$PATH

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl pkg-config \
    libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf \
    webkit2gtk-driver xvfb xauth \
  && rm -rf /var/lib/apt/lists/* \
  && test -n "${RUST_TOOLCHAIN}" \
  && curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs \
    | sh -s -- -y --no-modify-path --profile minimal --default-toolchain "${RUST_TOOLCHAIN}" \
  && rustc --version

COPY --from=oven/bun:1.4.0 /usr/local/bin/bun /usr/local/bin/bun

RUN cargo install tauri-driver --locked --version 2.1.0
