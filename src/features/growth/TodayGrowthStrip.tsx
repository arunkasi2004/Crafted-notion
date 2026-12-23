import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Target, TrendingUp } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { formatCurrency } from '@/lib/format';
import { useSalesGrowthData } from './hooks';
import { computeTargetAttainmentPct, computeWeightedPipeline } from './schemas';

export function TodayGrowthStrip({ currency }: { currency: string }) {
  const { targetsQuery, forecastQuery } = useSalesGrowthData();
  const targets = useMemo(() => targetsQuery.data ?? [], [targetsQuery.data]);
  const forecast = useMemo(() => forecastQuery.data ?? [], [forecastQuery.data]);

  const pipeline = useMemo(() => computeWeightedPipeline(forecast), [forecast]);
  const won = useMemo(
    () =>
      forecast
        .filter((r) => r.stage === 'Won')
        .reduce((a, r) => a + (Number(r.pipeline_value) || 0), 0),
    [forecast]
  );
  const targetAmt = useMemo(
    () => targets.reduce((a, t) => a + (Number(t.target_amount) || 0), 0),
    [targets]
  );
  const pct = computeTargetAttainmentPct(won, targetAmt);

  if (targets.length === 0 && forecast.length === 0) return null;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Link to="/reports" className="block">
        <Card className="hover:border-primary/40 transition-colors">
          <CardContent className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-2.5">
              <TrendingUp className="h-5 w-5 text-[#D9232A]" />
              <div>
                <p className="text-xs text-muted-foreground">Weighted Pipeline Forecast</p>
                <p className="font-semibold tabular-nums">
                  {formatCurrency(pipeline.weightedPipeline, currency)}
                </p>
              </div>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {pipeline.openCount} open leads
            </span>
          </CardContent>
        </Card>
      </Link>

      <Link to="/reports" className="block">
        <Card className="hover:border-primary/40 transition-colors">
          <CardContent className="flex items-center justify-between gap-3 py-4">
            <div className="flex items-center gap-2.5">
              <Target className="h-5 w-5 text-[#D9232A]" />
              <div>
                <p className="text-xs text-muted-foreground">Sales Target Attainment</p>
                <p className="font-semibold tabular-nums">{pct}%</p>
              </div>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              Target {formatCurrency(targetAmt, currency)}
            </span>
          </CardContent>
        </Card>
      </Link>
    </div>
  );
}
