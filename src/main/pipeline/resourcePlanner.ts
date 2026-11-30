import type {
  PipelineRunConfig,
  ResourcePlan,
  ResourcePlanRequest,
  SalmonParams,
} from '@shared/types';

export function validateSalmonParams(salmon: SalmonParams): void {
  if (!salmon || typeof salmon !== 'object') {
    throw new Error('Missing Salmon configuration parameters.');
  }
  if (
    !Number.isInteger(salmon.kmerSize) ||
    salmon.kmerSize < 11 ||
    salmon.kmerSize > 31 ||
    salmon.kmerSize % 2 === 0
  ) {
    throw new Error(
      `Salmon 2.11.0 kmerSize must be an odd integer between 11 and 31 (received ${String(
        salmon.kmerSize
      )}).`
    );
  }
  if (
    salmon.ramLimitGb !== undefined &&
    salmon.ramLimitGb !== null &&
    (!Number.isFinite(salmon.ramLimitGb) || salmon.ramLimitGb <= 0)
  ) {
    throw new Error(
      `ramLimitGb must be strictly greater than 0 when specified (received ${String(
        salmon.ramLimitGb
      )}).`
    );
  }
  if (
    !Number.isFinite(salmon.minScoreFraction) ||
    salmon.minScoreFraction < 0 ||
    salmon.minScoreFraction > 1
  ) {
    throw new Error(
      `minScoreFraction must be between 0.0 and 1.0 (received ${String(
        salmon.minScoreFraction
      )}).`
    );
  }
  if (!Number.isInteger(salmon.numBootstraps) || salmon.numBootstraps < 0) {
    throw new Error(
      `numBootstraps must be a non-negative integer (received ${String(
        salmon.numBootstraps
      )}).`
    );
  }
}

export function planPipelineResources(req: ResourcePlanRequest): ResourcePlan {
  if (
    req.ramLimitGb !== undefined &&
    req.ramLimitGb !== null &&
    (!Number.isFinite(req.ramLimitGb) || req.ramLimitGb <= 0)
  ) {
    throw new Error(
      `ramLimitGb must be strictly greater than 0 (received ${String(req.ramLimitGb)}).`
    );
  }

  const cpuBudget = Math.max(1, Math.floor(Number.isFinite(req.cpuBudget) ? req.cpuBudget : 1));
  const ramBudgetMb = Math.max(
    250,
    Math.floor(Number.isFinite(req.ramBudgetMb) ? req.ramBudgetMb : 250)
  );
  const nFiles = Math.max(1, Math.floor(Number.isFinite(req.nFiles) ? req.nFiles : 1));

  const effectiveRamMb =
    req.ramLimitGb !== undefined && req.ramLimitGb !== null
      ? Math.max(250, Math.min(ramBudgetMb, Math.floor(req.ramLimitGb * 1024)))
      : ramBudgetMb;

  // FastQC allocates --memory per thread (`total = fastqcMemoryMb * fastqcThreads`)
  // and enforces 100..10000 MB per thread, while SeqAnalyst enforces a >= 250 MB/file floor.
  const maxFastqcByRam = Math.max(1, Math.floor(effectiveRamMb / 250));
  const fastqcThreads = Math.max(1, Math.min(nFiles, cpuBudget, maxFastqcByRam));
  const fastqcMemoryMb = Math.max(
    250,
    Math.min(10000, Math.min(2048, Math.floor(effectiveRamMb / fastqcThreads)))
  );

  // fastp scaling plateaus beyond 8 threads
  const fastpThreads = Math.max(1, Math.min(8, cpuBudget));
  // Salmon uses full CPU budget
  const salmonThreads = cpuBudget;
  // Overlap FastQC with fastp/Salmon only when CPU & RAM budgets accommodate concurrent stages
  const overlapFastqcWithSalmon = cpuBudget >= 4 && effectiveRamMb >= 4096;

  const notes: string[] = [];
  if (fastqcThreads < Math.min(nFiles, cpuBudget)) {
    notes.push(
      `Clamped FastQC threads to ${fastqcThreads} to guarantee >=250 MB/thread within ${effectiveRamMb} MB RAM.`
    );
  }
  if (cpuBudget > 8) {
    notes.push(`Capped fastp threads at 8 (from ${cpuBudget} CPU budget) for optimal I/O efficiency.`);
  }
  if (req.ramLimitGb !== undefined && req.ramLimitGb !== null) {
    notes.push(`Effective RAM cap applied: ${effectiveRamMb} MB (${req.ramLimitGb} GB).`);
  }
  if (overlapFastqcWithSalmon) {
    notes.push('FastQC overlaps concurrently with fastp/Salmon.');
  } else {
    notes.push('FastQC completes before Salmon quantification due to compact CPU/RAM budget.');
  }

  return {
    cpuBudget,
    ramBudgetMb,
    nFiles,
    fastqcThreads,
    fastqcMemoryMb,
    fastpThreads,
    salmonThreads,
    overlapFastqcWithSalmon,
    notes,
  };
}

export function validatePipelineRunConfig(config: PipelineRunConfig): void {
  if (!config || typeof config !== 'object') {
    throw new Error('Pipeline configuration is required.');
  }
  if (!config.run_id || !config.run_id.trim()) {
    throw new Error('run_id is required.');
  }
  if (!config.outdir || !config.outdir.trim()) {
    throw new Error('outdir is required.');
  }
  if (!Array.isArray(config.samples) || config.samples.length === 0) {
    throw new Error('At least one FASTQ sample row is required.');
  }
  if (!Number.isFinite(config.cpu_budget) || config.cpu_budget < 1) {
    throw new Error(`cpu_budget must be >= 1 (received ${String(config.cpu_budget)}).`);
  }
  if (!Number.isFinite(config.ram_budget_mb) || config.ram_budget_mb < 250) {
    throw new Error(`ram_budget_mb must be >= 250 MB (received ${String(config.ram_budget_mb)}).`);
  }
  validateSalmonParams(config.salmon);
}
