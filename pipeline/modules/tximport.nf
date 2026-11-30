process TXIMPORT {
    tag "tximport"
    publishDir "${params.outdir}/tximport", mode: 'copy'

    input:
    path quant_dirs
    path gtf

    output:
    path "merged_lengthScaledTPM.csv", emit: length_scaled_tpm
    path "merged_counts.csv", emit: counts
    path "merged_tpm.csv", emit: tpm
    path "tx2gene.tsv", emit: tx2gene

    script:
    def gtfEsc = gtf.toString().replace("'", "'\"'\"'")
    def cacheDirEsc = (params.tx2gene_cache_dir ?: '/tmp/seqanalyst_tx2gene_cache').toString().replace("'", "'\"'\"'")
    def countsModeEsc = (params.counts_from_abundance ?: 'lengthScaledTPM').toString().replace("'", "'\"'\"'")
    def stripVersionEsc = 'true'
    def header = """
    export SEQANALYST_GTF='${gtfEsc}'
    export SEQANALYST_CACHE_DIR='${cacheDirEsc}'
    export SEQANALYST_COUNTS_MODE='${countsModeEsc}'
    export SEQANALYST_STRIP_VERSION='${stripVersionEsc}'
    """.stripIndent()
    header + '''
    mkdir -p "$SEQANALYST_CACHE_DIR"
    SEQANALYST_GTF_KEY=""
    if command -v python3 >/dev/null 2>&1; then
        SEQANALYST_GTF_KEY=$(python3 -c 'import os,sys; st=os.stat(sys.argv[1]); print(f"{st.st_size}_{st.st_mtime_ns}")' "$SEQANALYST_GTF" 2>/dev/null || true)
    fi
    if [ -z "$SEQANALYST_GTF_KEY" ] && stat -L -c '%s %.9Y' "$SEQANALYST_GTF" >/dev/null 2>&1; then
        SEQANALYST_GTF_KEY=$(stat -L -c '%s %.9Y' "$SEQANALYST_GTF" | awk '{ gsub(/\\./, "", $2); print $1 "_" $2 }')
    fi
    export SEQANALYST_GTF_KEY

    Rscript - <<'EOF'
gtf_path <- Sys.getenv("SEQANALYST_GTF")
cache_dir <- Sys.getenv("SEQANALYST_CACHE_DIR")
counts_mode <- Sys.getenv("SEQANALYST_COUNTS_MODE")
strip_version <- tolower(Sys.getenv("SEQANALYST_STRIP_VERSION")) == "true"
gtf_key <- Sys.getenv("SEQANALYST_GTF_KEY")

strip_ensembl <- function(x, strip_ver = TRUE) {
  x <- sub("\\\\|.*$", "", trimws(as.character(x)))
  if (strip_ver) {
    x <- sub("\\\\.[0-9]+(_PAR_Y)?$", "\\\\1", x)
  }
  x
}

if (!nzchar(gtf_key)) {
  info <- file.info(gtf_path)
  gtf_size <- as.character(as.numeric(info[["size"]]))
  gtf_mtime <- format(as.numeric(info[["mtime"]]), scientific = FALSE, digits = 16)
  gtf_mtime_clean <- gsub("[^0-9]", "", gtf_mtime)
  gtf_key <- paste0(gtf_size, "_", gtf_mtime_clean)
}

existing_caches <- sort(list.files(
  cache_dir,
  pattern = paste0("^tx2gene_.*_", gtf_key, "\\\\.tsv(\\\\.gz)?$"),
  full.names = TRUE
))

if (length(existing_caches) > 0L && file.exists(existing_caches[1L])) {
  cache_hit_path <- existing_caches[1L]
  con_in <- if (grepl("\\\\.gz$", cache_hit_path, ignore.case = TRUE)) {
    gzfile(cache_hit_path, "rt")
  } else {
    file(cache_hit_path, "rt")
  }
  tx2gene <- read.delim(
    con_in,
    sep = "\\t",
    header = FALSE,
    col.names = c("TXNAME", "GENEID"),
    stringsAsFactors = FALSE,
    quote = "",
    comment.char = ""
  )
  close(con_in)
  if (nrow(tx2gene) > 0L && identical(tx2gene[["TXNAME"]][1L], "TXNAME") && identical(tx2gene[["GENEID"]][1L], "GENEID")) {
    tx2gene <- tx2gene[-1L, , drop = FALSE]
  }
} else {
  con <- if (grepl("\\\\.gz$", gtf_path, ignore.case = TRUE)) gzfile(gtf_path, "rt") else file(gtf_path, "rt")
  lines <- readLines(con, warn = FALSE)
  close(con)
  lines <- lines[!startsWith(lines, "#") & nzchar(lines)]
  lines <- lines[grepl("transcript_id", lines, fixed = TRUE) & grepl("gene_id", lines, fixed = TRUE)]
  lines <- lines[grepl("^(?:[^\\t]*\\t){8}", lines, perl = TRUE)]

  if (length(lines) > 0L) {
    attrs <- sub("^(?:[^\\t]*\\t){8}", "", lines, perl = TRUE)
    m_tx <- regexpr('(?:^|[;[:space:]])transcript_id[[:space:]]+"([^"]+)"', attrs, perl = TRUE)
    m_gn <- regexpr('(?:^|[;[:space:]])gene_id[[:space:]]+"([^"]+)"', attrs, perl = TRUE)
    valid <- (m_tx > 0L) & (m_gn > 0L)
    if (any(valid)) {
      tx_cs <- attr(m_tx, "capture.start")[valid, 1L]
      tx_cl <- attr(m_tx, "capture.length")[valid, 1L]
      gn_cs <- attr(m_gn, "capture.start")[valid, 1L]
      gn_cl <- attr(m_gn, "capture.length")[valid, 1L]
      attrs_v <- attrs[valid]
      tx_raw <- sub("\\\\|.*$", "", trimws(substr(attrs_v, tx_cs, tx_cs + tx_cl - 1L)))
      gn_raw <- trimws(substr(attrs_v, gn_cs, gn_cs + gn_cl - 1L))
      tx2gene <- unique(data.frame(
        TXNAME = tx_raw,
        GENEID = gn_raw,
        stringsAsFactors = FALSE
      ))
    } else {
      tx2gene <- data.frame(TXNAME = character(0), GENEID = character(0), stringsAsFactors = FALSE)
    }
  } else {
    tx2gene <- data.frame(TXNAME = character(0), GENEID = character(0), stringsAsFactors = FALSE)
  }

  cache_file <- file.path(cache_dir, paste0("tx2gene_nf_", gtf_key, ".tsv.gz"))
  con_out <- gzfile(cache_file, "wt")
  write.table(tx2gene, file = con_out, sep = "\\t", row.names = FALSE, col.names = FALSE, quote = FALSE)
  close(con_out)
}

tx2gene[["TXNAME"]] <- strip_ensembl(tx2gene[["TXNAME"]], strip_version)
tx2gene[["GENEID"]] <- strip_ensembl(tx2gene[["GENEID"]], strip_version)
tx2gene <- unique(tx2gene)
write.table(tx2gene, file = "tx2gene.tsv", sep = "\\t", row.names = FALSE, quote = FALSE)

quant_files <- sort(list.files(".", pattern = "^quant\\\\.sf$", recursive = TRUE, full.names = TRUE))
if (length(quant_files) == 0L) {
  stop("No quant.sf files staged for TXIMPORT")
}
sample_names <- basename(dirname(quant_files))

norm_dir <- tempfile("quant_norm_")
dir.create(norm_dir, recursive = TRUE, showWarnings = FALSE)
norm_files <- character(length(quant_files))
for (idx in seq_along(quant_files)) {
  sname <- sample_names[idx]
  sdir <- file.path(norm_dir, sname)
  dir.create(sdir, recursive = TRUE, showWarnings = FALSE)
  qdf <- read.delim(quant_files[idx], sep = "\\t", header = TRUE, stringsAsFactors = FALSE, check.names = FALSE, comment.char = "")
  qdf[["Name"]] <- strip_ensembl(qdf[["Name"]], strip_version)
  if (anyDuplicated(qdf[["Name"]]) > 0L) {
    ord_names <- unique(qdf[["Name"]])
    tpm_num <- as.numeric(qdf[["TPM"]])
    elen_num <- as.numeric(qdf[["EffectiveLength"]])
    len_num <- as.numeric(qdf[["Length"]])
    reads_num <- as.numeric(qdf[["NumReads"]])
    tpm_sum <- rowsum(tpm_num, qdf[["Name"]], reorder = FALSE)[, 1L]
    reads_sum <- rowsum(reads_num, qdf[["Name"]], reorder = FALSE)[, 1L]
    w_elen <- rowsum(tpm_num * elen_num, qdf[["Name"]], reorder = FALSE)[, 1L]
    fac <- factor(qdf[["Name"]], levels = ord_names)
    mean_elen <- as.numeric(tapply(elen_num, fac, mean))
    mean_len <- as.numeric(tapply(len_num, fac, mean))
    avg_elen <- ifelse(tpm_sum[ord_names] > 0, w_elen[ord_names] / tpm_sum[ord_names], mean_elen)
    qdf <- data.frame(
      Name = ord_names,
      Length = mean_len,
      EffectiveLength = avg_elen,
      TPM = as.numeric(tpm_sum[ord_names]),
      NumReads = as.numeric(reads_sum[ord_names]),
      check.names = FALSE,
      stringsAsFactors = FALSE
    )
  }
  out_qf <- file.path(sdir, "quant.sf")
  write.table(qdf, file = out_qf, sep = "\\t", row.names = FALSE, quote = FALSE)
  norm_files[idx] <- out_qf
}
names(norm_files) <- sample_names

txi_lstpm <- tximport::tximport(
  norm_files,
  type = "salmon",
  tx2gene = tx2gene,
  ignoreTxVersion = FALSE,
  ignoreAfterBar = FALSE,
  countsFromAbundance = counts_mode
)
txi_raw <- tximport::tximport(
  norm_files,
  type = "salmon",
  tx2gene = tx2gene,
  ignoreTxVersion = FALSE,
  ignoreAfterBar = FALSE,
  countsFromAbundance = "no"
)

unlink(norm_dir, recursive = TRUE)

write_mat <- function(mat, out_path) {
  df <- data.frame(gene_id = rownames(mat), mat, check.names = FALSE, stringsAsFactors = FALSE)
  write.csv(df, file = out_path, row.names = FALSE, quote = FALSE)
}

write_mat(round(txi_lstpm[["counts"]]), "merged_lengthScaledTPM.csv")
write_mat(txi_raw[["counts"]], "merged_counts.csv")
write_mat(txi_raw[["abundance"]], "merged_tpm.csv")
EOF
    '''.stripIndent()

    stub:
    """
    printf "gene_id,SampleA\\nENSG00000182378_PAR_Y,120\\n" > merged_lengthScaledTPM.csv
    printf "gene_id,SampleA\\nENSG00000182378_PAR_Y,120.0\\n" > merged_counts.csv
    printf "gene_id,SampleA\\nENSG00000182378_PAR_Y,50.0\\n" > merged_tpm.csv
    printf "TXNAME\\tGENEID\\nENST00000367770\\tENSG00000182378_PAR_Y\\n" > tx2gene.tsv
    """
}
