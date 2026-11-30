// Canonical exports required by PROJECT.md § Interface Contracts #3
export { runEnvironmentDoctor } from './envDoctor';
export { translateWsl2Path } from './wsl2';
export { scanAndPairFastqs, computeFastqMd5s } from './fastq';
export {
  listReferenceBundles,
  downloadReferenceBundle,
  buildSalmonIndex,
  checkTx2GeneCacheStatus,
} from './references';
export { planPipelineResources } from './resourcePlanner';
export { readMultiqcHtml } from './parsers';
export { pipelineRunner } from './runner';

// Pure helper exports for unit testing & modular callers
export { validateSalmonParams, validatePipelineRunConfig } from './resourcePlanner';
export {
  parseExecutionTrace,
  parseDurationToSeconds,
  parseMemoryToMb,
  mapProcessNameToStage,
  parseSalmonMetaAndFastp,
  resolvePipelineOutputArtifacts,
} from './parsers';
export {
  generateSamplesheetCsv,
  generateMode1ParamsJson,
  generateMode2ParamsJson,
  generateMode2NextflowConfig,
  writeRunConfigArtifacts,
} from './nfcoreGenerator';
export {
  computeBsdSumR,
  updateBsdSumR,
  parseEnsemblChecksums,
  parseGencodeMd5Sums,
} from './references';
export {
  resolvePipelineDir,
  resolveDockerDir,
  resolvePipelineMainNf,
  resolvePipelineConfig,
  resolveNfCoreDir,
} from './pathResolver';
export { quotePosixShellArg } from './wsl2';
export { PipelineTelemetryRecorder } from './telemetry';
