import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Polygon, Text as SvgText, TSpan } from 'react-native-svg';

import { Text } from './Text';
import { useTheme } from './theme';
import { radius, space, type as fonts } from './tokens';

export interface RadarSkill {
  label: string;
  xp: number;
}

export interface SkillsRadarProps {
  skills: readonly RadarSkill[];
  size?: number;
}

const RINGS = 3;

/**
 * Skills as a radar (react-native-svg: Expo Go has no Skia). Each spoke is a skill, scaled to the
 * strongest one, so the shape shows balance rather than size. Fewer than three skills can't make a
 * shape: those are bars. Every value is the server's per-skill XP; nothing is computed here but
 * geometry.
 */
export function SkillsRadar({ skills, size = 300 }: SkillsRadarProps) {
  const { theme } = useTheme();
  const max = Math.max(1, ...skills.map((s) => s.xp));
  const summary = skills.map((s) => `${s.label} ${s.xp} XP`).join(', ');

  if (skills.length < 3) {
    return (
      <View style={styles.bars} accessible accessibilityLabel={summary}>
        {skills.map((s) => (
          <View key={s.label} style={styles.barRow}>
            <Text variant="small" color="ink2" style={styles.barLabel} numberOfLines={1}>
              {s.label}
            </Text>
            <View style={[styles.track, { backgroundColor: theme.surface2 }]}>
              <View style={[styles.fill, { width: `${(s.xp / max) * 100}%`, backgroundColor: theme.ink }]} />
            </View>
            <Text variant="mono" color="ink3">
              {s.xp}
            </Text>
          </View>
        ))}
      </View>
    );
  }

  const c = size / 2;
  const h = size * 0.86;
  const cy = h / 2;
  const r = Math.min(cy - 28, c - 78); // room for labels on every side
  const n = skills.length;
  const at = (i: number, k: number) => {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    return { x: c + Math.cos(a) * r * k, y: cy + Math.sin(a) * r * k };
  };
  const shape = skills.map((s, i) => at(i, s.xp / max)).map((p) => `${p.x},${p.y}`).join(' ');
  const empty = skills.every((s) => s.xp === 0);

  return (
    <View style={styles.center} accessible accessibilityRole="image" accessibilityLabel={`Skills: ${summary}`}>
      <Svg width={size} height={h}>
        <G>
          {Array.from({ length: RINGS }, (_, k) => (
            <Polygon
              key={k}
              points={skills.map((_, i) => at(i, (k + 1) / RINGS)).map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none"
              stroke={theme.line2}
              strokeWidth={1}
            />
          ))}
          {skills.map((_, i) => {
            const p = at(i, 1);
            return <Line key={i} x1={c} y1={cy} x2={p.x} y2={p.y} stroke={theme.line} strokeWidth={1} />;
          })}
          {!empty && <Polygon points={shape} fill={theme.sky} fillOpacity={0.55} stroke={theme.ink} strokeWidth={2} strokeLinejoin="round" />}
          {!empty && skills.map((s, i) => {
            const p = at(i, s.xp / max);
            return <Circle key={s.label} cx={p.x} cy={p.y} r={3.5} fill={theme.ink} />;
          })}
          {skills.map((s, i) => {
            const p = at(i, 1.14);
            const side = Math.abs(p.x - c) < 8 ? 0 : p.x > c ? 1 : -1;
            const anchor = side === 0 ? 'middle' : side > 0 ? 'start' : 'end';
            // Long labels wrap at the first space, so a side label never runs off the card.
            const lines = s.label.length > 10 && s.label.includes(' ') ? [s.label.slice(0, s.label.indexOf(' ')), s.label.slice(s.label.indexOf(' ') + 1)] : [s.label];
            const top = p.y + 4 - (lines.length - 1) * 7 + (side === 0 && p.y < cy ? -4 : side === 0 ? 6 : 0);
            return (
              <SvgText key={s.label} x={p.x + side * 4} y={top} fontSize={12} fontFamily={fonts.bodyMed} fill={theme.ink2} textAnchor={anchor}>
                {lines.map((line, li) => (
                  <TSpan key={li} x={p.x + side * 4} dy={li === 0 ? 0 : 14}>
                    {line}
                  </TSpan>
                ))}
              </SvgText>
            );
          })}
        </G>
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center' },
  bars: { gap: space.md },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  barLabel: { width: 96 },
  track: { flex: 1, height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: radius.pill },
});
