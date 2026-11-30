include { FASTQC }       from './modules/fastqc'
include { FASTP }        from './modules/fastp'
include { SALMON_INDEX } from './modules/salmon_index'
include { SALMON_QUANT } from './modules/salmon_quant'
include { TXIMPORT }     from './modules/tximport'
include { MULTIQC }      from './modules/multiqc'

workflow {
    if (!params.samplesheet_path) {
        error "Parameter 'samplesheet_path' is required."
    }
    if (!params.salmon_index_dir && !params.fasta_path) {
        error "Either 'salmon_index_dir' or 'fasta_path' must be provided."
    }

    ch_reads = channel
        .fromPath(params.samplesheet_path, checkIfExists: true)
        .splitCsv(header: true, strip: true)
        .map { row ->
            def sampleId = row.sample?.toString()?.trim()
            if (!sampleId) {
                error "Samplesheet row is missing required 'sample' identifier."
            }
            [sampleId, row]
        }
        .groupTuple()
        .flatMap { sampleId, rows ->
            rows.withIndex().collect { row, idx ->
                def fq1 = file(row.fastq_1.toString().trim(), checkIfExists: true)
                def fq2Raw = row.fastq_2 ? row.fastq_2.toString().trim() : ''
                def isSe = fq2Raw.isEmpty()
                def stranded = (row.strandedness ?: 'auto').toString().trim()
                def meta = [
                    id          : sampleId,
                    lane_idx    : idx + 1,
                    single_end  : isSe,
                    strandedness: stranded
                ]
                def reads = isSe ? [fq1] : [fq1, file(fq2Raw, checkIfExists: true)]
                [meta, reads]
            }
        }

    FASTQC(ch_reads)
    FASTP(ch_reads)

    ch_trimmed_grouped = FASTP.out.reads
        .map { meta, trimmed ->
            def filesList = (trimmed instanceof List) ? trimmed.sort { a, b -> a.name <=> b.name } : [trimmed]
            def r1 = filesList[0]
            def r2 = meta.single_end ? null : filesList[1]
            [meta.id, meta, r1, r2]
        }
        .groupTuple(by: 0)
        .map { _sampleId, metas, r1List, r2List ->
            def sortedMetas = metas.sort { a, b -> a.lane_idx <=> b.lane_idx }
            def primaryMeta = sortedMetas[0]
            def sortedR1 = r1List.sort { a, b -> a.name <=> b.name }
            def cleanR2 = primaryMeta.single_end
                ? []
                : r2List.findAll { f -> f != null }.sort { a, b -> a.name <=> b.name }
            [primaryMeta, sortedR1, cleanR2]
        }

    if (params.salmon_index_dir) {
        ch_salmon_index = channel
            .fromPath(params.salmon_index_dir, type: 'dir', checkIfExists: true)
            .first()
    } else {
        ch_fasta = channel.fromPath(params.fasta_path, checkIfExists: true).first()
        ch_decoys = params.decoys_path
            ? channel.fromPath(params.decoys_path, checkIfExists: true).first()
            : channel.value([])
        SALMON_INDEX(ch_fasta, ch_decoys)
        ch_salmon_index = SALMON_INDEX.out.index
    }

    def allowOverlap = (params.resource_plan?.overlapFastqcWithSalmon != false)
    ch_qc_gate = allowOverlap
        ? channel.value(true)
        : FASTQC.out.zip.map { _meta, z -> z }.collect().map { _all -> true }

    SALMON_QUANT(ch_trimmed_grouped, ch_salmon_index, ch_qc_gate)

    if (params.gtf_path) {
        ch_gtf = channel.fromPath(params.gtf_path, checkIfExists: true).first()
        ch_quant_dirs = SALMON_QUANT.out.quant_dir
            .map { _meta, qdir -> qdir }
            .collect()
        TXIMPORT(ch_quant_dirs, ch_gtf)
    }

    ch_multiqc_inputs = FASTQC.out.zip
        .map { _meta, z -> z }
        .mix(
            FASTP.out.json.map { _meta, j -> j },
            SALMON_QUANT.out.quant_dir.map { _meta, d -> d }
        )
        .collect()

    MULTIQC(ch_multiqc_inputs)
}
