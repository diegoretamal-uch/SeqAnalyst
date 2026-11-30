import React from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { useSeqAnalystStore, WorkspaceSectionId } from '@store/useSeqAnalystStore';

export const GuidedStepBar: React.FC = () => {
  const activeSection = useSeqAnalystStore((s) => s.activeSection);
  const setActiveSection = useSeqAnalystStore((s) => s.setActiveSection);
  const datasetSummary = useSeqAnalystStore((s) => s.datasetSummary);
  const exploratoryResult = useSeqAnalystStore((s) => s.exploratoryResult);
  const deseqResult = useSeqAnalystStore((s) => s.deseqResult);
  const gseaResult = useSeqAnalystStore((s) => s.gseaResult);
  const pipelineStatus = useSeqAnalystStore((s) => s.pipelineStatus);

  const steps: Array<{
    num: number;
    label: string;
    target: WorkspaceSectionId;
    activeOn: WorkspaceSectionId[];
    done: boolean;
  }> = [
    {
      num: 1,
      label: '1. Data & Health',
      target: 'samples',
      activeOn: ['upstream_pipeline', 'samples', 'counts_pca', 'health_scorecard'],
      done: Boolean(datasetSummary && (exploratoryResult || datasetSummary.source_type === 'idep_deseq2')),
    },
    {
      num: 2,
      label: '2. Differential Expression',
      target: 'differential',
      activeOn: ['differential', 'multi_contrast'],
      done: Boolean(deseqResult),
    },
    {
      num: 3,
      label: '3. Pathways & Mechanisms',
      target: 'gsea',
      activeOn: ['gsea', 'mechanisms', 'validation'],
      done: Boolean(gseaResult),
    },
    {
      num: 4,
      label: '4. Figures & Submission',
      target: 'figure_studio',
      activeOn: ['figure_studio', 'layout_studio', 'publish'],
      done: false,
    },
  ];

  return (
    <div className="step-bar" data-testid="guided-step-bar">
      <span
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          textTransform: 'uppercase',
          color: 'var(--text-muted)',
          marginRight: 6,
        }}
      >
        Workflow:
      </span>
      {steps.map((step, idx) => {
        const isActive = step.activeOn.includes(activeSection);
        return (
          <React.Fragment key={step.num}>
            <button
              type="button"
              className={`step-pill ${isActive ? 'active' : ''} ${
                step.done ? 'done' : ''
              }`}
              onClick={() => setActiveSection(step.target)}
              data-testid={`guided-step-${step.num}`}
            >
              {step.done && <Check size={11} color="#16a34a" />}
              <span>{step.label}</span>
            </button>
            {idx < steps.length - 1 && (
              <ChevronRight size={12} color="var(--text-muted)" />
            )}
          </React.Fragment>
        );
      })}
      <button
        type="button"
        className={`step-pill ${activeSection === 'upstream_pipeline' ? 'active' : ''}`}
        style={{ marginLeft: 'auto' }}
        onClick={() => setActiveSection('upstream_pipeline')}
        data-testid="guided-step-upstream"
      >
        <span>Upstream FASTQ</span>
        {pipelineStatus !== 'idle' && (
          <span className="badge badge-neutral mono">{pipelineStatus}</span>
        )}
      </button>
    </div>
  );
};
