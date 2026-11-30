process SALMON_QUANT {
    tag "${meta.id}"
    publishDir "${params.outdir}/salmon", mode: 'copy'

    input:
    tuple val(meta), path(r1_reads), path(r2_reads)
    path index_dir
    val qc_gate

    output:
    tuple val(meta), path("${meta.id}"), emit: quant_dir
    tuple val(meta), path("${meta.id}/quant.sf"), emit: quant_sf

    script:
    def alignmentMode = (params.salmon?.alignmentMode ?: 'selective').toString()
    def isSketch = alignmentMode == 'sketch'
    def requestedLib = (params.salmon?.libType ?: 'A').toString()
    def resolvedLib = requestedLib
    if (requestedLib == 'A' && meta.strandedness && meta.strandedness != 'auto') {
        if (meta.single_end) {
            resolvedLib = meta.strandedness == 'forward' ? 'SF' : (meta.strandedness == 'reverse' ? 'SR' : 'U')
        } else {
            resolvedLib = meta.strandedness == 'forward' ? 'ISF' : (meta.strandedness == 'reverse' ? 'ISR' : 'IU')
        }
    }

    def r1List = (r1_reads instanceof List) ? r1_reads : [r1_reads]
    def r2List = (r2_reads instanceof List) ? r2_reads : (r2_reads ? [r2_reads] : [])
    def readsArg = meta.single_end
        ? "-r ${r1List.collect { f -> "\"${f}\"" }.join(' ')}"
        : "-1 ${r1List.collect { f -> "\"${f}\"" }.join(' ')} -2 ${r2List.collect { f -> "\"${f}\"" }.join(' ')}"

    def sketchFlag = isSketch ? '--sketch' : ''
    def minScoreFlag = (!isSketch && params.salmon?.minScoreFraction != null) ? "--minScoreFraction ${params.salmon.minScoreFraction}" : ''
    def gcBiasFlag = params.salmon?.gcBias ? '--gcBias' : ''
    def seqBiasFlag = params.salmon?.seqBias ? '--seqBias' : ''
    def numBoot = (params.salmon?.numBootstraps ?: 0) as int
    def bootFlag = numBoot > 0 ? "--numBootstraps ${numBoot}" : ''
    def detFlag = (params.salmon?.deterministicRad != false) ? '--deterministic' : ''
    """
    salmon quant \\
        -i "${index_dir}" \\
        -l ${resolvedLib} \\
        ${readsArg} \\
        -p ${task.cpus} \\
        -o "${meta.id}" \\
        ${sketchFlag} \\
        ${minScoreFlag} \\
        ${gcBiasFlag} \\
        ${seqBiasFlag} \\
        ${bootFlag} \\
        ${detFlag}
    """

    stub:
    """
    mkdir -p "${meta.id}/aux_info"
    printf "Name\\tLength\\tEffectiveLength\\tTPM\\tNumReads\\nENST00000367770.8\\t1200\\t980.0\\t50.0\\t120.0\\n" > "${meta.id}/quant.sf"
    echo '{"salmon_version":"2.11.0","num_processed":10000,"num_mapped":8500,"percent_mapped":85.0,"library_types":["ISR"]}' > "${meta.id}/aux_info/meta_info.json"
    """
}
