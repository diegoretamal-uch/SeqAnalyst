process SALMON_INDEX {
    tag "${fasta.simpleName}"
    publishDir "${params.outdir}/salmon_index", mode: 'copy'

    input:
    path fasta
    path decoys

    output:
    path "salmon_index", emit: index

    script:
    def kmer = (params.salmon?.kmerSize ?: 31) as int
    if (kmer < 11 || kmer > 31 || kmer % 2 == 0) {
        error "Salmon 2.11.0 requires an odd k-mer length between 11 and 31 (got ${kmer})."
    }
    def gencodeFlag = params.salmon?.gencodeHeaders ? '--gencode' : ''
    def hasDecoys = params.salmon?.decoyAware && decoys != null && !(decoys instanceof List && decoys.isEmpty())
    def decoysFlag = hasDecoys ? "-d \"${decoys}\"" : ''
    def ramLim = params.salmon?.ramLimitGb
    def ramFlag = (ramLim != null && (ramLim as double) > 0) ? "--ramLimit ${Math.max(1, Math.ceil(ramLim as double) as int)}" : ''
    """
    salmon index \\
        -t "${fasta}" \\
        -i salmon_index \\
        -k ${kmer} \\
        -p ${task.cpus} \\
        ${gencodeFlag} \\
        ${decoysFlag} \\
        ${ramFlag}
    """

    stub:
    """
    mkdir -p salmon_index
    echo '{"salmon_version":"2.11.0","k":31}' > salmon_index/info.json
    touch salmon_index/pos.bin salmon_index/sshash.bin
    """
}
