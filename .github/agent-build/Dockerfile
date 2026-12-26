# Build environment for the static musl remote agent (`release.yml` and
# `release-cache-warm.yml`). Pinned Alpine base image (multi-arch index digest)
# + official rustup installer, so the Rust version comes straight from
# `rust-toolchain.toml` via `--build-arg RUST_TOOLCHAIN=...` without waiting on
# Docker Hub `library/rust` image releases.
#
# The installer is pinned by version and SHA-256 because this image builds a
# signed binary. Dependabot does not bump it: change the version and both sums
# together, from https://static.rust-lang.org/rustup/archive/<version>/<target>/rustup-init.sha256
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e

ARG RUST_TOOLCHAIN

ENV RUSTUP_HOME=/usr/local/rustup \
    CARGO_HOME=/usr/local/cargo \
    PATH=/usr/local/cargo/bin:$PATH

RUN apk add --no-cache \
      ca-certificates \
      curl \
      gcc \
      musl-dev \
    && test -n "${RUST_TOOLCHAIN}" \
    && arch="$(apk --print-arch)" \
    && case "$arch" in \
         x86_64) sha256=a397e77f0ad7c5238e11a33ac1b3dfe93afe226fe58eea5193b137046c9e1fce ;; \
         aarch64) sha256=d1a89ace81f633bc00a712e34a95fb4131609ac7f1f1719657742709b18116c7 ;; \
         *) echo "unsupported architecture: $arch" >&2; exit 1 ;; \
       esac \
    && curl --proto '=https' --tlsv1.2 -sSf -o /tmp/rustup-init \
      "https://static.rust-lang.org/rustup/archive/1.29.4/${arch}-unknown-linux-musl/rustup-init" \
    && echo "${sha256}  /tmp/rustup-init" | sha256sum -c - \
    && chmod +x /tmp/rustup-init \
    && /tmp/rustup-init -y --no-modify-path --profile minimal --default-toolchain "${RUST_TOOLCHAIN}" \
    && rm /tmp/rustup-init \
    && rustc --version
