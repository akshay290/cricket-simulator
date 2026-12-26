import { useEffect, useMemo, useRef } from 'react';
import { scoreDensity, type InningsSample } from './delivery-distribution';

export interface DistributionSeries {
  label: string;
  samples: InningsSample[];
  wicketCounts: number[];
}

type Plot = (context: CanvasRenderingContext2D, width: number, height: number, colors: string[]) => void;

function ChartCanvas({ label, plot }: { label: string; plot: Plot }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      if (width === 0 || height === 0) return;
      const density = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      context.setTransform(density, 0, 0, density, 0, 0);
      const style = getComputedStyle(canvas);
      const colors = ['--batch-ink', '--batch-grid', '--batch-real', '--batch-before', '--batch-after', '--batch-band']
        .map(property => style.getPropertyValue(property).trim());
      plot(context, width, height, colors);
    };
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [plot]);
  return <canvas ref={ref} className="delivery-batch-canvas" role="img" aria-label={label} />;
}

const percentTop = (peak: number) => Math.max(4, Math.ceil(peak * 1.08 / 4) * 4);

function axes(context: CanvasRenderingContext2D, width: number, height: number, top: number, colors: string[]) {
  const left = 43;
  const bottom = height - 29;
  const plotWidth = width - left - 14;
  const y = (percent: number) => bottom - percent / top * (bottom - 14);
  context.font = '11px system-ui, sans-serif';
  context.lineWidth = 1;
  context.strokeStyle = colors[1];
  context.fillStyle = colors[0];
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let i = 0; i <= 4; i++) {
    const value = top * i / 4;
    const row = y(value);
    context.beginPath();
    context.moveTo(left, row);
    context.lineTo(left + plotWidth, row);
    context.stroke();
    context.fillText(`${value}%`, left - 7, row);
  }
  context.textAlign = 'center';
  context.textBaseline = 'top';
  return { left, bottom, plotWidth, y };
}

function ScoreChart({ series, target }: { series: DistributionSeries[]; target: [number, number] | null }) {
  const { minimum, maximum, lines } = useMemo(() => {
    const scores = series.flatMap(row => row.samples.map(sample => sample.runs));
    const minimum = Math.max(0, Math.floor(Math.min(...scores) / 10) * 10 - 10);
    const maximum = Math.ceil(Math.max(...scores) / 10) * 10 + 10;
    return { minimum, maximum, lines: series.map(row => scoreDensity(row.samples, minimum, maximum)) };
  }, [series]);
  const plot: Plot = (context, width, height, colors) => {
    const peak = Math.max(...lines.flatMap(line => line.map(point => point.percent)));
    const { left, bottom, plotWidth, y } = axes(context, width, height, percentTop(peak), colors);
    const x = (value: number) => left + (value - minimum) / (maximum - minimum) * plotWidth;
    if (target && target[0] <= maximum && target[1] >= minimum) {
      const leftEdge = x(Math.max(minimum, target[0]));
      const rightEdge = x(Math.min(maximum, target[1]));
      context.fillStyle = colors[5];
      context.fillRect(leftEdge, 14, rightEdge - leftEdge, bottom - 14);
    }
    context.fillStyle = colors[0];
    const interval = Math.max(10, Math.ceil((maximum - minimum) / (width > 500 ? 7 : 4) / 10) * 10);
    for (let tick = Math.ceil(minimum / interval) * interval; tick <= maximum; tick += interval) {
      context.fillText(String(tick), x(tick), bottom + 8);
    }
    lines.forEach((line, index) => {
      context.strokeStyle = colors[index + 2];
      context.lineWidth = 2.2;
      context.lineJoin = 'round';
      context.setLineDash(lines.length > 1 && index === 0 ? [5, 4] : []);
      context.beginPath();
      line.forEach(({ score, percent }, pointIndex) => {
        if (pointIndex === 0) context.moveTo(x(score), y(percent));
        else context.lineTo(x(score), y(percent));
      });
      context.stroke();
    });
    context.setLineDash([]);
  };
  return <figure className="delivery-batch-chart">
    <figcaption><strong>Score distribution</strong><span>Runs · smoothed share per 10 runs</span></figcaption>
    <ChartCanvas label={`Score density for ${series.map(item => item.label).join(', ')}.${target ? ' The shaded band is your target range.' : ''}`} plot={plot} />
  </figure>;
}

function WicketChart({ series }: { series: DistributionSeries[] }) {
  const plot: Plot = (context, width, height, colors) => {
    const percentages = series.map(({ wicketCounts, samples }) => wicketCounts.map(count => 100 * count / samples.length));
    const { left, bottom, plotWidth, y } = axes(context, width, height, percentTop(Math.max(...percentages.flat())), colors);
    const group = plotWidth / 11;
    const bar = group * .7 / series.length;
    for (let wicket = 0; wicket <= 10; wicket++) {
      const centre = left + (wicket + .5) * group;
      for (let seriesIndex = 0; seriesIndex < series.length; seriesIndex++) {
        const top = y(percentages[seriesIndex][wicket]);
        context.fillStyle = colors[seriesIndex + 2];
        context.fillRect(centre - bar * series.length / 2 + bar * seriesIndex, top, bar - 1, bottom - top);
      }
      context.fillStyle = colors[0];
      context.fillText(String(wicket), centre, bottom + 8);
    }
  };
  return <figure className="delivery-batch-chart">
    <figcaption><strong>Wickets lost</strong><span>Share of innings at each wicket count</span></figcaption>
    <ChartCanvas label={series.map(item => `${item.label}: ${item.wicketCounts.map((count, wickets) => `${wickets} wickets, ${count} innings`).join('; ')}`).join('. ')} plot={plot} />
  </figure>;
}

export function DistributionCharts({ series, target }: { series: DistributionSeries[]; target: [number, number] | null }) {
  return <div className="delivery-batch-charts">
    <div className="delivery-batch-legend">
      {series.map((item, index) => <span key={item.label}><i data-series={index} aria-hidden="true" />{item.label}</span>)}
      {target && <span><i className="delivery-batch-band" aria-hidden="true" />Target band</span>}
    </div>
    <ScoreChart series={series} target={target} />
    <WicketChart series={series} />
  </div>;
}
