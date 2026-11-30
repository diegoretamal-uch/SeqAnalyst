process FASTQC {
    tag "${meta.id}_L${meta.lane_idx}"
    publishDir "${params.outdir}/fastqc", mode: 'copy'

    input:
    tuple val(meta), path(reads)

    output:
    tuple val(meta), path("*_fastqc.zip"), emit: zip
    tuple val(meta), path("*_fastqc.html"), emit: html

    script:
    def rawMemMb = (params.resource_plan?.fastqcMemoryMb ?: 512) as int
    def memMb = Math.max(250, Math.min(10000, rawMemMb))
    def readArgs = reads.collect { r -> "\"${r}\"" }.join(' ')
    """
    mkdir -p fastqc_out
    fastqc \\
        --quiet \\
        --noextract \\
        --threads ${task.cpus} \\
        --memory ${memMb} \\
        --outdir fastqc_out \\
        ${readArgs}
    mv fastqc_out/*_fastqc.zip .
    mv fastqc_out/*_fastqc.html .
    """

    stub:
    def prefix = "${meta.id}_L${meta.lane_idx}"
    """
    touch "${prefix}_fastqc.zip"
    echo "<html><body>FastQC stub for ${prefix}</body></html>" > "${prefix}_fastqc.html"
    """
}
