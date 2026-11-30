import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Sparkles,
} from 'lucide-react';
import { InsightCard } from '@shared/types';
import { useSeqAnalystStore } from '@store/useSeqAnalystStore';

interface InsightBannerProps {
  cards: InsightCard[];
  title?: string;
}

export const InsightBanner: React.FC<InsightBannerProps> = ({
  cards,
  title = 'Insights',
}) => {
  const triggerInsightAction = useSeqAnalystStore((s) => s.triggerInsightAction);
  const expanded = useSeqAnalystStore((s) => s.insightsExpanded);
  const setExpanded = useSeqAnalystStore((s) => s.setInsightsExpanded);

  if (!cards || cards.length === 0) return null;

  const visibleCards = cards.slice(0, 4);

  return (
    <div
      className="panel"
      data-testid="insight-banner"
      style={{ marginBottom: 4 }}
    >
      {/* Compact 1-row clickable chip bar (reclaims ~100px vertical chart height) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          padding: '4px 8px',
          background: 'var(--bg-chrome)',
          borderBottom: expanded ? '1px solid var(--border-chrome)' : 'none',
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            flexWrap: 'wrap',
            minWidth: 0,
            flex: 1,
          }}
        >
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontWeight: 700,
              fontSize: 11,
              color: 'var(--text-secondary)',
              marginRight: 2,
              whiteSpace: 'nowrap',
            }}
          >
            <Sparkles size={12} />
            {title}:
          </span>

          {visibleCards.map((card) => {
            const badgeCls =
              card.severity === 'alert'
                ? 'badge-alert'
                : card.severity === 'warning'
                ? 'badge-warning'
                : card.severity === 'success'
                ? 'badge-success'
                : 'badge-info';
            const Icon =
              card.severity === 'alert' || card.severity === 'warning'
                ? AlertTriangle
                : card.severity === 'success'
                ? CheckCircle2
                : Info;
            const hasAction = Boolean(
              card.action_label && (card.action_target || card.action_payload)
            );
            return (
              <span
                key={card.id}
                className={`badge ${badgeCls}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '2px 6px',
                  maxWidth: 320,
                  cursor: 'pointer',
                }}
                title={`${card.title}: ${card.message}`}
                onClick={() => setExpanded(!expanded)}
              >
                <Icon size={11} style={{ flexShrink: 0 }} />
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {card.title}
                </span>
                {hasAction && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerInsightAction(card);
                    }}
                    title={card.action_label ?? undefined}
                    data-testid={!expanded ? `insight-action-${card.id}` : undefined}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: 'inherit',
                      padding: '0 2px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      opacity: 0.85,
                    }}
                  >
                    <ArrowRight size={11} />
                  </button>
                )}
              </span>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setExpanded(!expanded)}
          data-testid="insight-banner-toggle"
          style={{ flexShrink: 0 }}
        >
          {expanded ? (
            <>
              Hide
              <ChevronUp size={11} />
            </>
          ) : (
            <>
              Details ({cards.length})
              <ChevronDown size={11} />
            </>
          )}
        </button>
      </div>

      {/* Expandable Full Insight Cards */}
      {expanded && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: 6,
            padding: 8,
            background: 'var(--bg-surface-muted)',
          }}
        >
          {visibleCards.map((card) => {
            const badgeCls =
              card.severity === 'alert'
                ? 'badge-alert'
                : card.severity === 'warning'
                ? 'badge-warning'
                : card.severity === 'success'
                ? 'badge-success'
                : 'badge-info';
            const Icon =
              card.severity === 'alert' || card.severity === 'warning'
                ? AlertTriangle
                : card.severity === 'success'
                ? CheckCircle2
                : Info;
            return (
              <div
                key={card.id}
                style={{
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-chrome)',
                  padding: '6px 8px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 5,
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 5,
                      marginBottom: 3,
                    }}
                  >
                    <span className={`badge ${badgeCls}`}>
                      <Icon size={11} />
                      {card.severity.toUpperCase()}
                    </span>
                    <strong style={{ fontSize: 11.5 }}>{card.title}</strong>
                  </div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 11.5 }}>
                    {card.message}
                  </div>
                </div>
                {card.action_label && (card.action_target || card.action_payload) && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => triggerInsightAction(card)}
                      data-testid={`insight-action-${card.id}`}
                    >
                      {card.action_label}
                      <ArrowRight size={11} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
