import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { Colors, Radius, Spacing, Typography } from '../theme/designSystem';

export interface ChartDatum {
  label: string;
  value: number;
}

interface SimpleBarChartProps {
  title: string;
  unit: string;
  data: readonly ChartDatum[];
  emptyMessage?: string;
}

/**
 * Lightweight SVG Bar Chart using existing `react-native-svg` (zero extra deps).
 * Displays clear units, axis labels, and an accessible text summary.
 */
export const SimpleBarChart: React.FC<SimpleBarChartProps> = ({
  title,
  unit,
  data,
  emptyMessage = 'No data available for the selected range.',
}) => {
  const recent = data.slice(-6);
  const maxVal = recent.reduce((m, d) => Math.max(m, d.value), 0);

  if (recent.length === 0 || maxVal <= 0) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.empty}>{emptyMessage}</Text>
      </View>
    );
  }

  const width = 300;
  const height = 130;
  const padLeft = 28;
  const padBottom = 24;
  const padTop = 14;
  const plotW = width - padLeft - 10;
  const plotH = height - padBottom - padTop;
  const slotW = plotW / recent.length;
  const barW = Math.max(12, Math.min(28, slotW * 0.55));

  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`${title}: ${recent.map((d) => `${d.label} ${d.value} ${unit}`).join(', ')}`}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.unit}>{unit}</Text>
      </View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line
          x1={padLeft}
          y1={padTop + plotH}
          x2={width - 8}
          y2={padTop + plotH}
          stroke={Colors.borderStrong}
          strokeWidth={1}
        />
        <SvgText
          x={4}
          y={padTop + 8}
          fill={Colors.textMuted}
          fontSize="9"
        >
          {Math.round(maxVal)}
        </SvgText>
        <SvgText
          x={4}
          y={padTop + plotH}
          fill={Colors.textMuted}
          fontSize="9"
        >
          0
        </SvgText>
        {recent.map((d, idx) => {
          const barH = Math.max(2, (d.value / maxVal) * plotH);
          const x = padLeft + idx * slotW + (slotW - barW) / 2;
          const y = padTop + plotH - barH;
          return (
            <React.Fragment key={`${d.label}_${idx}`}>
              <Rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={4}
                fill={Colors.accentLime}
              />
              <SvgText
                x={x + barW / 2}
                y={y - 3}
                fill={Colors.textPrimary}
                fontSize="9"
                textAnchor="middle"
              >
                {d.value}
              </SvgText>
              <SvgText
                x={x + barW / 2}
                y={height - 6}
                fill={Colors.textSecondary}
                fontSize="8"
                textAnchor="middle"
              >
                {d.label.slice(-5)}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>
    </View>
  );
};

interface SimpleLineChartProps {
  title: string;
  unit: string;
  data: readonly ChartDatum[];
  emptyMessage?: string;
}

/**
 * Lightweight SVG Line Chart plotting discrete recorded sessions only
 * (never interpolates missing dates).
 */
export const SimpleLineChart: React.FC<SimpleLineChartProps> = ({
  title,
  unit,
  data,
  emptyMessage = 'Record at least 2 sessions to view a trend line.',
}) => {
  const recent = data.slice(-8);
  if (recent.length < 2) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.empty}>{emptyMessage}</Text>
      </View>
    );
  }

  const maxVal = Math.max(1, ...recent.map((d) => d.value));
  const minVal = Math.min(0, ...recent.map((d) => d.value));
  const span = Math.max(1, maxVal - minVal);

  const width = 300;
  const height = 130;
  const padLeft = 28;
  const padRight = 14;
  const padBottom = 24;
  const padTop = 14;
  const plotW = width - padLeft - padRight;
  const plotH = height - padBottom - padTop;

  const coords = recent.map((d, idx) => {
    const x =
      padLeft +
      (recent.length === 1 ? plotW / 2 : (idx / (recent.length - 1)) * plotW);
    const y = padTop + plotH - ((d.value - minVal) / span) * plotH;
    return { x, y, ...d };
  });

  const pointsAttr = coords.map((c) => `${c.x},${c.y}`).join(' ');

  return (
    <View
      style={styles.card}
      accessible
      accessibilityLabel={`${title}: ${recent.map((d) => `${d.label} ${d.value} ${unit}`).join(', ')}`}
    >
      <View style={styles.headerRow}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.unit}>{unit}</Text>
      </View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        <Line
          x1={padLeft}
          y1={padTop + plotH}
          x2={width - padRight}
          y2={padTop + plotH}
          stroke={Colors.borderStrong}
          strokeWidth={1}
        />
        <SvgText x={4} y={padTop + 8} fill={Colors.textMuted} fontSize="9">
          {Math.round(maxVal)}
        </SvgText>
        <SvgText x={4} y={padTop + plotH} fill={Colors.textMuted} fontSize="9">
          {Math.round(minVal)}
        </SvgText>
        <Polyline
          points={pointsAttr}
          fill="none"
          stroke={Colors.accentLime}
          strokeWidth={2}
        />
        {coords.map((c, idx) => (
          <React.Fragment key={`${c.label}_${idx}`}>
            <Circle cx={c.x} cy={c.y} r={3.5} fill={Colors.accentLime} />
            <SvgText
              x={c.x}
              y={height - 6}
              fill={Colors.textSecondary}
              fontSize="8"
              textAnchor="middle"
            >
              {c.label.slice(-5)}
            </SvgText>
          </React.Fragment>
        ))}
      </Svg>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.bgCard,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderSubtle,
    gap: Spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    color: Colors.textPrimary,
    fontSize: Typography.bodySize,
    fontWeight: '700',
  },
  unit: {
    color: Colors.accentLime,
    fontSize: Typography.microSize,
    fontWeight: '700',
  },
  empty: {
    color: Colors.textSecondary,
    fontSize: Typography.captionSize,
    paddingVertical: Spacing.sm,
  },
});
