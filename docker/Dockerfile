# SeqAnalyst Phase 3 — Reproducible Bioinformatics Pipeline Container
# Image: seqanalyst-pipeline
# Contains external CLI/R tools invoked strictly at arm's length by Nextflow / SeqAnalyst:
#   - FastQC 0.12.1 (GPL-3.0)
#   - fastp 1.3.6 (MIT)
#   - Salmon 2.11.0 (BSD-3-Clause)
#   - MultiQC 1.28 (GPL-3.0)
#   - R 4.4.3 + Bioconductor 3.20: tximport, txdbmaker, DESeq2, apeglm, fgsea
# Runs as non-root user `seqanalyst`.

FROM rocker/r-ver:4.4.3

ARG TARGETARCH
ARG FASTQC_VERSION=0.12.1
ARG FASTQC_SHA256=5f4dba8780231a25a6b8e11ab2c238601920c9704caa5458d9de559575d58aa7
ARG FASTP_VERSION=1.3.6
ARG FASTP_AMD64_SHA256=817df51647ecdacc1642daabe2438c744828ccda2d3634d90395ea91e3a7bc1f
ARG FASTP_SRC_SHA256=4a282e9bbcbce849cd4ed3527e59469ad2cf7cf8d3cbe99debabaca985030946
ARG SALMON_VERSION=2.11.0
ARG SALMON_AMD64_SHA256=e15b1ef0c4bece9c2ce271e2acbafb6ac1dc22b4b038fe8380f849455b9d8527
ARG SALMON_ARM64_SHA256=7d87e73701e3310a09fe3cfa5e2d8e72dea6b6dcf2a0f9bc800b868d8d8995dc
ARG MULTIQC_VERSION=1.28
ARG BIOC_VERSION=3.20

LABEL org.opencontainers.image.title="seqanalyst-pipeline" \
      org.opencontainers.image.description="Pinned reproducible RNA-seq container (FastQC 0.12.1, fastp 1.3.6, Salmon 2.11.0, MultiQC 1.28, R 4.4 / Bioconductor 3.20)" \
      org.opencontainers.image.version="1.0.0" \
      org.opencontainers.image.licenses="MIT (SeqAnalyst wrapper); external container tools retain upstream licenses"

ENV DEBIAN_FRONTEND=noninteractive \
    LC_ALL=C.UTF-8 \
    LANG=C.UTF-8 \
    PATH="/usr/local/bin:/opt/multiqc-venv/bin:${PATH}"

# 1. System runtime + R/Bioconductor build dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        unzip \
        xz-utils \
        perl \
        default-jre-headless \
        procps \
        python3 \
        python3-venv \
        python3-pip \
        libxml2-dev \
        libcurl4-openssl-dev \
        libssl-dev \
        zlib1g-dev \
        libbz2-dev \
        liblzma-dev \
        libfontconfig1-dev \
        libharfbuzz-dev \
        libfribidi-dev \
        libfreetype6-dev \
        libpng-dev \
        libtiff5-dev \
        libjpeg-dev \
        libglpk-dev \
        libgsl-dev \
    && rm -rf /var/lib/apt/lists/*

# 2. FastQC 0.12.1 (SHA256 verified)
RUN set -eux; \
    curl -fsSL "https://www.bioinformatics.babraham.ac.uk/projects/fastqc/fastqc_v${FASTQC_VERSION}.zip" -o /tmp/fastqc.zip; \
    echo "${FASTQC_SHA256}  /tmp/fastqc.zip" | sha256sum -c -; \
    unzip -q /tmp/fastqc.zip -d /opt; \
    chmod +x /opt/FastQC/fastqc; \
    ln -sf /opt/FastQC/fastqc /usr/local/bin/fastqc; \
    rm -f /tmp/fastqc.zip; \
    fastqc --version

# 3. fastp 1.3.6 (SHA256 verified)
RUN set -eux; \
    ARCH="${TARGETARCH:-$(dpkg --print-architecture)}"; \
    if [ "${ARCH}" = "amd64" ]; then \
        curl -fsSL "https://opengene.org/fastp/fastp.${FASTP_VERSION}" -o /usr/local/bin/fastp; \
        echo "${FASTP_AMD64_SHA256}  /usr/local/bin/fastp" | sha256sum -c -; \
        chmod 0755 /usr/local/bin/fastp; \
    else \
        apt-get update && apt-get install -y --no-install-recommends \
            build-essential pkg-config libisal-dev libdeflate-dev libhwy-dev; \
        curl -fsSL "https://github.com/OpenGene/fastp/archive/refs/tags/v${FASTP_VERSION}.tar.gz" -o /tmp/fastp.tar.gz; \
        echo "${FASTP_SRC_SHA256}  /tmp/fastp.tar.gz" | sha256sum -c -; \
        mkdir -p /tmp/fastp-src; \
        tar -xzf /tmp/fastp.tar.gz -C /tmp/fastp-src --strip-components=1; \
        make -C /tmp/fastp-src -j"$(nproc)"; \
        make -C /tmp/fastp-src install; \
        rm -rf /tmp/fastp.tar.gz /tmp/fastp-src /var/lib/apt/lists/*; \
    fi; \
    fastp --version

# 4. Salmon 2.11.0 (SHA256 verified, multi-arch amd64/arm64)
RUN set -eux; \
    ARCH="${TARGETARCH:-$(dpkg --print-architecture)}"; \
    case "${ARCH}" in \
        amd64) \
            SALMON_TARGET="x86_64-unknown-linux-gnu"; \
            SALMON_SHA256="${SALMON_AMD64_SHA256}"; \
            ;; \
        arm64) \
            SALMON_TARGET="aarch64-unknown-linux-gnu"; \
            SALMON_SHA256="${SALMON_ARM64_SHA256}"; \
            ;; \
        *) \
            echo "Unsupported architecture for Salmon ${SALMON_VERSION}: ${ARCH}" >&2; \
            exit 1; \
            ;; \
    esac; \
    curl -fsSL "https://github.com/COMBINE-lab/salmon/releases/download/v${SALMON_VERSION}/salmon-cli-${SALMON_TARGET}.tar.xz" -o /tmp/salmon.tar.xz; \
    echo "${SALMON_SHA256}  /tmp/salmon.tar.xz" | sha256sum -c -; \
    mkdir -p "/opt/salmon-${SALMON_VERSION}"; \
    tar -xJf /tmp/salmon.tar.xz -C "/opt/salmon-${SALMON_VERSION}" --strip-components=1; \
    chmod +x "/opt/salmon-${SALMON_VERSION}/salmon"; \
    ln -sf "/opt/salmon-${SALMON_VERSION}/salmon" /usr/local/bin/salmon; \
    rm -f /tmp/salmon.tar.xz; \
    salmon --version

# 5. MultiQC 1.28 in isolated virtualenv (PEP 668 compliant)
RUN set -eux; \
    python3 -m venv /opt/multiqc-venv; \
    /opt/multiqc-venv/bin/pip install --no-cache-dir --upgrade pip setuptools wheel; \
    /opt/multiqc-venv/bin/pip install --no-cache-dir "multiqc==${MULTIQC_VERSION}"; \
    ln -sf /opt/multiqc-venv/bin/multiqc /usr/local/bin/multiqc; \
    multiqc --version

# 6. Bioconductor 3.20 (tximport, txdbmaker, DESeq2, apeglm, fgsea)
# Install libcurl3t64-gnutls for Bioconductor's official container binaries (Rsamtools.so),
# preserve rocker/r-ver's pre-configured pinned Posit Package Manager (P3M) binary repo,
# and use curl with automatic retries so transient TLS/SSL hiccups never drop dependencies.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libcurl3t64-gnutls \
    && rm -rf /var/lib/apt/lists/* \
    && Rscript -e "ua <- getOption('HTTPUserAgent'); \
    options(timeout = 600, download.file.method = 'curl', \
        download.file.extra = c('-fSL', '--connect-timeout', '20', '--speed-limit', '1024', '--speed-time', '30', '--max-time', '180', '--retry', '5', '--retry-delay', '2', '--retry-all-errors', '-A', shQuote(ua))); \
    if (!requireNamespace('BiocManager', quietly = TRUE)) install.packages('BiocManager'); \
    BiocManager::install(version = '${BIOC_VERSION}', ask = FALSE, update = FALSE); \
    pkgs <- c('tximport', 'txdbmaker', 'DESeq2', 'apeglm', 'fgsea'); \
    ncpus <- max(1L, parallel::detectCores() - 1L); \
    site_repo <- if (identical(R.version[['arch']], 'x86_64')) 'https://bioconductor.org/packages/${BIOC_VERSION}/container-binaries/bioconductor_docker' else character(); \
    for (attempt in 1:3) { \
        missing <- pkgs[!vapply(pkgs, function(p) requireNamespace(p, quietly = TRUE), logical(1))]; \
        if (length(missing) == 0L) break; \
        message(sprintf('Installing Bioconductor packages (attempt %d/3): %s', attempt, paste(missing, collapse = ', '))); \
        tryCatch(BiocManager::install(missing, version = '${BIOC_VERSION}', site_repository = site_repo, ask = FALSE, update = FALSE, Ncpus = ncpus), error = function(e) message(conditionMessage(e))); \
    }; \
    ok <- vapply(pkgs, function(p) { \
        res <- tryCatch({ loadNamespace(p); TRUE }, error = function(e) { message(sprintf('Load error for %s: %s', p, conditionMessage(e))); FALSE }); \
        res \
    }, logical(1)); \
    if (!all(ok)) stop('Failed to install Bioconductor packages: ', paste(pkgs[!ok], collapse = ', '))"

# 7. Non-root runtime user (avoids UID 1000 collision with Ubuntu 24.04's default user)
# Writable /tmp XDG/matplotlib dirs ensure clean execution under host UID mapping (-u uid:gid).
RUN groupadd -r seqanalyst \
    && useradd -r -g seqanalyst -m -d /home/seqanalyst -s /bin/bash seqanalyst \
    && mkdir -p /workspace \
    && chown -R seqanalyst:seqanalyst /workspace /home/seqanalyst

ENV XDG_CACHE_HOME=/tmp/.cache \
    XDG_CONFIG_HOME=/tmp/.config \
    MPLCONFIGDIR=/tmp/.matplotlib

USER seqanalyst
WORKDIR /workspace

CMD ["/bin/bash"]
