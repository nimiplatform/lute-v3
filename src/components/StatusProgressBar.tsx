import type { BookStats } from '../lute/types';

export interface StatusProgressBarProps {
  readonly stats: BookStats;
  readonly showLegend?: boolean;
  readonly testId?: string;
}

export function StatusProgressBar({ stats, showLegend = false, testId }: StatusProgressBarProps) {
  const denominator = Math.max(1, stats.totalTokens - stats.ignoredCount);
  const pct = (value: number) => `${((value / denominator) * 100).toFixed(2)}%`;

  return (
    <div>
      <div className="lute-status-bar-wrap">
        <div
          className="lute-status-bar"
          role="img"
          aria-label={`${stats.knownPercent}% known words (${stats.knownCount} known, ${stats.learningCount} learning, ${stats.unknownCount} unknown)`}
        >
          {stats.knownCount > 0 && (
            <div className="lute-bar-seg-known" style={{ width: pct(stats.knownCount) }} title={`Known / Well Known: ${stats.knownCount}`} />
          )}
          {stats.counts[4] > 0 && (
            <div className="lute-bar-seg-4" style={{ width: pct(stats.counts[4]) }} title={`Almost Known (4): ${stats.counts[4]}`} />
          )}
          {stats.counts[3] > 0 && (
            <div className="lute-bar-seg-3" style={{ width: pct(stats.counts[3]) }} title={`Learning (3): ${stats.counts[3]}`} />
          )}
          {stats.counts[2] > 0 && (
            <div className="lute-bar-seg-2" style={{ width: pct(stats.counts[2]) }} title={`Familiar (2): ${stats.counts[2]}`} />
          )}
          {stats.counts[1] > 0 && (
            <div className="lute-bar-seg-1" style={{ width: pct(stats.counts[1]) }} title={`New (1): ${stats.counts[1]}`} />
          )}
          {stats.unknownCount > 0 && (
            <div className="lute-bar-seg-0" style={{ width: pct(stats.unknownCount) }} title={`Unknown (0): ${stats.unknownCount}`} />
          )}
        </div>
        <span className="lute-badge lute-badge-known" data-testid={testId}>
          {stats.knownPercent}% known
        </span>
      </div>

      {showLegend && (
        <div className="lute-legend-row" style={{ marginTop: '0.45rem' }}>
          <span className="lute-legend-item">
            <span className="lute-legend-dot lute-bar-seg-0" />
            Unknown: {stats.unknownCount}
          </span>
          <span className="lute-legend-item">
            <span className="lute-legend-dot lute-bar-seg-1" />
            1 New: {stats.counts[1]}
          </span>
          <span className="lute-legend-item">
            <span className="lute-legend-dot lute-bar-seg-2" />
            2 Familiar: {stats.counts[2]}
          </span>
          <span className="lute-legend-item">
            <span className="lute-legend-dot lute-bar-seg-3" />
            3 Learning: {stats.counts[3]}
          </span>
          <span className="lute-legend-item">
            <span className="lute-legend-dot lute-bar-seg-4" />
            4 Almost: {stats.counts[4]}
          </span>
          <span className="lute-legend-item">
            <span className="lute-legend-dot lute-bar-seg-known" />
            Known: {stats.knownCount}
          </span>
        </div>
      )}
    </div>
  );
}
