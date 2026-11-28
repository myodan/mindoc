FROM ghcr.io/convex/convex-backend:latest

ARG TARGETARCH
RUN set -eu; \
    case "$TARGETARCH" in \
      amd64) platform=x86_64; digest=9283dd9ecd3182ddb50eeba9a2f26d2d23b5386e39defb081e52a3706916e65d ;; \
      arm64) platform=aarch64; digest=85d17b51b96badadafd4a1f890c0d182a44d3100ff1a9f41c9235bf901f4cdd8 ;; \
      *) echo "Unsupported rhwp architecture: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    apt-get update; \
    apt-get install -y --no-install-recommends fonts-dejavu-core libfontconfig1 libfreetype6; \
    curl --fail --silent --show-error --location --retry 3 \
      "https://github.com/edwardkim/rhwp/releases/download/v0.9.1/rhwp-v0.9.1-linux-${platform}.tar.gz" \
      -o /tmp/rhwp.tar.gz; \
    echo "$digest  /tmp/rhwp.tar.gz" | sha256sum --check; \
    tar -xzf /tmp/rhwp.tar.gz -C /tmp rhwp/rhwp; \
    install -m755 /tmp/rhwp/rhwp /usr/local/bin/rhwp; \
    rhwp --version; \
    rm -rf /tmp/rhwp /tmp/rhwp.tar.gz /var/lib/apt/lists/*
