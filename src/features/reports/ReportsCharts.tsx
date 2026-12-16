import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { downloadCsvFile } from '@/lib/csv';

interface MonthlyRevenuePoint {
  month: string;
  revenue: number;
}

interface PipelineStagePoint {
  stage: string;
  count: number;
  value: number;
}

export function ReportsCharts({
  monthlyRevenue,
  pipelineByStage,
}: {
  monthlyRevenue: MonthlyRevenuePoint[];
  pipelineByStage: PipelineStagePoint[];
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-primary" />
              <span>Revenue by month</span>
            </CardTitle>
            <CardDescription>Collected client payments in selected range.</CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsvFile(
                'revenue-by-month',
                ['Month', 'Collected Revenue'],
                monthlyRevenue.map((r) => [r.month, r.revenue])
              )
            }
          >
            <Download className="h-4 w-4" />
            <span>CSV</span>
          </Button>
        </CardHeader>
        <CardContent>
          {monthlyRevenue.length === 0 ? (
            <p className="py-10 text-center text-base text-muted-foreground">
              No recorded payments in this date range yet.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyRevenue}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#D9232A" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
          <div>
            <CardTitle>Pipeline value by stage</CardTitle>
            <CardDescription>Count and rough budget value per pipeline stage.</CardDescription>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              downloadCsvFile(
                'pipeline-by-stage',
                ['Stage', 'Leads', 'Pipeline Value'],
                pipelineByStage.map((s) => [s.stage, s.count, s.value])
              )
            }
          >
            <Download className="h-4 w-4" />
            <span>CSV</span>
          </Button>
        </CardHeader>
        <CardContent>
          {pipelineByStage.length === 0 ? (
            <p className="py-10 text-center text-base text-muted-foreground">
              No leads in the selected date range.
            </p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={pipelineByStage}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E5E5" />
                  <XAxis dataKey="stage" fontSize={11} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#111111" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
