import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import { chartTheme, threatColor } from '../lib/chart-theme.js';

interface ThreatGaugeProps {
  score: number;
  riskLevel?: 'low' | 'medium' | 'high';
}

export function ThreatGauge({ score, riskLevel }: ThreatGaugeProps) {
  const color = riskLevel ? threatColor[riskLevel] : chartTheme.scan;

  const data = [
    { value: score, fill: color },
    { value: 100 - score, fill: chartTheme.track },
  ];

  return (
    <div className="relative w-32 h-32">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            cx="50%"
            cy="50%"
            startAngle={180}
            endAngle={0}
            innerRadius={40}
            outerRadius={60}
            dataKey="value"
            stroke="none"
          >
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.fill} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <div className="text-3xl font-display font-bold text-text">{score}</div>
        <div className="text-xs font-mono text-text-muted">/ 100</div>
      </div>
    </div>
  );
}
