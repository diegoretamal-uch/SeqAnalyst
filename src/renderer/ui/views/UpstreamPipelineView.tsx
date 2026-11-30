import React, { useState } from 'react';
import { Activity, FileSearch, FolderGit2, Settings2 } from 'lucide-react';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';
import { UpstreamConfigTab } from '../components/UpstreamConfigTab';
import { UpstreamFastqTab } from '../components/UpstreamFastqTab';
import { UpstreamMonitorTab } from '../components/UpstreamMonitorTab';
import { UpstreamQcTab } from '../components/UpstreamQcTab';

type UpstreamTabId = 'fastq' | 'config' | 'monitor' | 'qc';

export const UpstreamPipelineView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<UpstreamTabId>('fastq');
  const fastqRows = useSeqAnalystStore((s) => s.fastqRows);
  const pipelineConfig = useSeqAnalystStore((s) => s.pipelineConfig);
  const pipelineStatus = useSeqAnalystStore((s) => s.pipelineStatus);
  const salmonMappingStats = useSeqAnalystStore((s) => s.salmonMappingStats);

  const tabs: Array<{
    id: UpstreamTabId;
    label: string;
    icon: React.ReactNode;
    badge?: string;
  }> = [
    {
      id: 'fastq',
      label: '1. FASTQ Auto-Pairer',
      icon: <FileSearch size={12} />,
      badge: fastqRows.length > 0 ? `${fastqRows.length}` : undefined,
    },
    {
      id: 'config',
      label: '2. References & Pipeline Config',
      icon: <Settings2 size={12} />,
      badge:
        pipelineConfig.mode === 'nfcore_rnaseq' ? 'nf-core' : 'SalmonFlow',
    },
    {
      id: 'monitor',
      label: '3. Live Pipeline Monitor',
      icon: <Activity size={12} />,
      badge: pipelineStatus !== 'idle' ? pipelineStatus : undefined,
    },
    {
      id: 'qc',
      label: '4. MultiQC & Mapping QC',
      icon: <FolderGit2 size={12} />,
      badge:
        salmonMappingStats.length > 0
          ? `${salmonMappingStats.length}`
          : undefined,
    },
  ];

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
      data-testid="upstream-pipeline-view"
    >
      <div className="panel">
        <div
          className="panel-header"
          style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}
        >
          <span>
            Entry Point A — Upstream Raw FASTQ Pipeline (Nextflow DSL2 / nf-core/rnaseq)
          </span>
          <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            Profile: {pipelineConfig.profile} • Species:{' '}
            {pipelineConfig.species.toUpperCase()}
          </span>
        </div>
        <div
          className="panel-body"
          style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '6px 10px' }}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`btn btn-sm ${
                activeTab === tab.id ? 'btn-primary' : ''
              }`}
              onClick={() => setActiveTab(tab.id)}
              data-testid={`upstream-tab-${tab.id}`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {tab.badge && (
                <span className="badge badge-neutral mono">{tab.badge}</span>
              )}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'fastq' && <UpstreamFastqTab />}
      {activeTab === 'config' && <UpstreamConfigTab />}
      {activeTab === 'monitor' && <UpstreamMonitorTab />}
      {activeTab === 'qc' && <UpstreamQcTab />}
    </div>
  );
};
