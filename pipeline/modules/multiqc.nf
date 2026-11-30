process MULTIQC {
    tag "multiqc"
    publishDir "${params.outdir}/multiqc", mode: 'copy'

    input:
    path qc_inputs

    output:
    path "multiqc_report.html", emit: report
    path "multiqc_data", emit: data

    script:
    """
    multiqc --force --outdir . .
    """

    stub:
    """
    mkdir -p multiqc_data
    echo "<html><body>MultiQC stub report</body></html>" > multiqc_report.html
    printf "Sample\\tPercent_Mapped\\nSampleA\\t85.0\\n" > multiqc_data/multiqc_general_stats.txt
    """
}
