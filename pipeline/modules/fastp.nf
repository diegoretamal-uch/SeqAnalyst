process FASTP {
    tag "${meta.id}_L${meta.lane_idx}"
    publishDir "${params.outdir}/fastp", mode: 'copy', pattern: "*.fastp.{json,html}"

    input:
    tuple val(meta), path(reads)

    output:
    tuple val(meta), path("*.trimmed.fastq.gz"), emit: reads
    tuple val(meta), path("*.fastp.json"), emit: json
    tuple val(meta), path("*.fastp.html"), emit: html

    script:
    def prefix = "${meta.id}_L${meta.lane_idx}"
    def threads = Math.max(1, Math.min(8, task.cpus as int))
    if (meta.single_end) {
        """
        fastp \\
            -i "${reads[0]}" \\
            -o "${prefix}.SE.trimmed.fastq.gz" \\
            --thread ${threads} \\
            --json "${prefix}.fastp.json" \\
            --html "${prefix}.fastp.html"
        """
    } else {
        """
        fastp \\
            -i "${reads[0]}" \\
            -I "${reads[1]}" \\
            -o "${prefix}_R1.trimmed.fastq.gz" \\
            -O "${prefix}_R2.trimmed.fastq.gz" \\
            --detect_adapter_for_pe \\
            --thread ${threads} \\
            --json "${prefix}.fastp.json" \\
            --html "${prefix}.fastp.html"
        """
    }

    stub:
    def prefix = "${meta.id}_L${meta.lane_idx}"
    def jsonBody = '{"summary":{"before_filtering":{"total_reads":10000},"after_filtering":{"total_reads":9800}}}'
    if (meta.single_end) {
        """
        echo -n "" | gzip -c > "${prefix}.SE.trimmed.fastq.gz"
        echo '${jsonBody}' > "${prefix}.fastp.json"
        echo "<html><body>fastp stub ${prefix}</body></html>" > "${prefix}.fastp.html"
        """
    } else {
        """
        echo -n "" | gzip -c > "${prefix}_R1.trimmed.fastq.gz"
        echo -n "" | gzip -c > "${prefix}_R2.trimmed.fastq.gz"
        echo '${jsonBody}' > "${prefix}.fastp.json"
        echo "<html><body>fastp stub ${prefix}</body></html>" > "${prefix}.fastp.html"
        """
    }
}
