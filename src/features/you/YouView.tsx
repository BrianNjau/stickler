import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { levelProgress, type Player, type Trophy } from '@/lib/progress';
import {
  Card,
  EmptyState,
  ErrorState,
  LiveGradient,
  radius,
  Ring,
  Screen,
  ScreenHeader,
  size,
  SkillsRadar,
  Skeleton,
  space,
  StatNumber,
  Text,
  TrophyMark,
  useTheme,
  type TintName,
} from '@/ui';
import { Flame, Lock, Settings } from '@/ui/icons';

import { youCopy as copy } from './copy';

export type YouState = { kind: 'loading' } | { kind: 'error'; retry: () => void } | { kind: 'ready'; player: Player };

const TINTS: readonly TintName[] = ['mint', 'butter', 'sky', 'lilac', 'blush'];

function Hero({ p }: { p: Player }) {
  const { theme, hero } = useTheme();
  const into = levelProgress(p);
  const toNext = p.levelNext - p.xp;
  return (
    <Card elevation="hero" style={styles.hero}>
      <View style={styles.heroRow}>
        <Ring value={into} size={86} color={theme.amber} track={hero.track} label={`${copy.level} ${p.level}, ${Math.round(into * 100)}% ${copy.ofNext}`}>
          <StatNumber value={p.level} variant="h1" fg={hero.fg} accessibilityLabel={`${copy.level} ${p.level}`} />
        </Ring>
        <View style={styles.grow}>
          <Text variant="label" fg={theme.amber}>
            {copy.level} {p.level}
          </Text>
          <StatNumber value={p.xp} format={(n) => `${n.toLocaleString()} XP`} variant="h2" fg={hero.fg} />
          <Text variant="small" fg={hero.fg2}>
            {copy.toNext(toNext, p.level + 1)}
          </Text>
        </View>
      </View>
      <View style={styles.heroFoot}>
        {/* The streak pill: one of liveGradient's four places. */}
        <View style={[styles.streak, p.streak === 0 && { borderWidth: 1, borderColor: hero.track }]} accessible accessibilityLabel={copy.streak(p.streak)}>
          {/* The live gradient is for a streak that is alive; at zero the pill is just an outline. */}
          {p.streak > 0 && <LiveGradient radius={radius.pill} opacity={0.9} />}
          <Flame size={15} color={hero.fg} fill={p.streak > 0 ? hero.fg : 'none'} />
          <Text variant="label" fg={hero.fg}>
            {copy.streak(p.streak)}
          </Text>
        </View>
        <Text variant="small" fg={hero.fg2}>
          {p.xpToday > 0 ? copy.today(p.xpToday) : copy.todayNone}
        </Text>
      </View>
    </Card>
  );
}

function Stat({ value, label, format }: { value: number; label: string; format?: (n: number) => string }) {
  const { theme } = useTheme();
  return (
    <View style={[styles.stat, { backgroundColor: theme.surface, borderColor: theme.line }]}>
      <StatNumber value={value} format={format} variant="h2" />
      <Text variant="small" color="ink2">
        {label}
      </Text>
    </View>
  );
}

function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        <Text variant="h2" accessibilityRole="header" style={styles.grow}>
          {title}
        </Text>
        {aside ? (
          <Text variant="mono" color="ink3">
            {aside}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function TrophyTile({ t, i }: { t: Trophy; i: number }) {
  const { theme, tint } = useTheme();
  const look = t.earnedOn ? tint(TINTS[i % TINTS.length]!) : { bg: theme.surface2, fg: theme.ink3 };
  return (
    <View
      style={[styles.trophy, { backgroundColor: look.bg }]}
      accessible
      accessibilityLabel={`${t.title}. ${t.description}. ${t.earnedOn ? copy.earned(t.earnedOn) : copy.locked}`}
    >
      {t.earnedOn ? <TrophyMark size={26} fg={look.fg} bg={look.bg} /> : <Lock size={20} color={look.fg} />}
      <Text variant="small" fg={look.fg} style={styles.trophyName} numberOfLines={3}>
        {t.title}
      </Text>
    </View>
  );
}

function Ready({ p }: { p: Player }) {
  const { theme } = useTheme();
  const earned = p.badges.filter((b) => b.earnedOn).length;
  const fresh = p.xp === 0;
  const skillsQuiet = p.skills.every((s) => s.xp === 0);
  return (
    <View style={styles.stack}>
      <Hero p={p} />
      {fresh ? (
        <EmptyState mascot={{ persona: 'nimbus', mood: 'happy' }} line={copy.fresh.line} action={{ label: copy.fresh.action, onPress: () => router.navigate('/') }} />
      ) : (
        <View style={styles.stats}>
          <Stat value={Math.round(p.focusMinutes / 6)} format={(n) => (n / 10).toFixed(1)} label={copy.focusHours} />
          <Stat value={p.blocks} label={copy.blocks} />
          <Stat value={p.bestCombo} format={(n) => `x${n}`} label={copy.bestCombo} />
        </View>
      )}
      <Section title={copy.skills} aside={skillsQuiet ? undefined : copy.skillsAside}>
        <Card>
          {p.skills.length === 0 ? (
            <Text color="ink2">{copy.noSkills}</Text>
          ) : (
            <>
              <SkillsRadar skills={p.skills} />
              {skillsQuiet ? (
                <Text variant="small" color="ink2" style={styles.center}>
                  {copy.skillsQuiet}
                </Text>
              ) : (
                <View style={styles.legend}>
                  {p.skills.map((s) => (
                    <Text key={s.key} variant="small" color="ink2">
                      <Text variant="small" style={styles.bold}>
                        {s.label}
                      </Text>{' '}
                      {s.xp.toLocaleString()} XP{s.xp7d > 0 ? <Text variant="small" fg={theme.good}>{` · +${s.xp7d} ${copy.thisWeek}`}</Text> : null}
                    </Text>
                  ))}
                </View>
              )}
            </>
          )}
        </Card>
      </Section>
      <Section title={copy.trophies} aside={`${earned} / ${p.badges.length}`}>
        {earned === 0 && (
          <Text variant="small" color="ink2">
            {copy.noTrophies}
          </Text>
        )}
        <View style={styles.grid}>
          {p.badges.map((t, i) => (
            <TrophyTile key={t.key} t={t} i={i} />
          ))}
        </View>
      </Section>
    </View>
  );
}

function Loading() {
  return (
    <View style={styles.stack}>
      <Card elevation="hero" style={styles.hero} accessible accessibilityLabel={copy.loading} accessibilityState={{ busy: true }}>
        <View style={styles.heroRow}>
          <Skeleton onHero width={86} height={86} rounded={43} />
          <View style={[styles.grow, styles.gap]}>
            <Skeleton onHero width="40%" height={11} />
            <Skeleton onHero width="70%" height={20} />
            <Skeleton onHero width="85%" height={12} />
          </View>
        </View>
      </Card>
      <View style={styles.stats}>
        <Skeleton height={72} rounded={radius.panel} style={styles.grow} />
        <Skeleton height={72} rounded={radius.panel} style={styles.grow} />
        <Skeleton height={72} rounded={radius.panel} style={styles.grow} />
      </View>
      <Skeleton height={300} rounded={radius.panel} />
    </View>
  );
}

/** You: level and progress, streak, skills radar and the trophy cabinet. All from fn_player. */
export function YouView({ name, state, footer }: { name: string | null; state: YouState; footer?: ReactNode }) {
  const { theme } = useTheme();
  return (
    <Screen>
      <ScreenHeader
        title={name ?? copy.title}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={copy.settings}
            onPress={() => router.push('/settings')}
            style={[styles.gear, { backgroundColor: theme.surface, borderColor: theme.line }]}
          >
            <Settings size={20} color={theme.ink} />
          </Pressable>
        }
      />
      {state.kind === 'loading' && <Loading />}
      {state.kind === 'error' && <ErrorState hero message={copy.loadFailed.message} action={{ label: copy.loadFailed.action, onPress: state.retry }} />}
      {state.kind === 'ready' && <Ready p={state.player} />}
      {footer}
    </Screen>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  gap: { gap: space.sm },
  center: { textAlign: 'center' },
  bold: { fontWeight: '600' },
  hero: { gap: space.lg },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  heroFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  streak: { flexDirection: 'row', alignItems: 'center', gap: space.xs, paddingHorizontal: space.md, minHeight: 32, borderRadius: radius.pill, overflow: 'hidden' },
  stats: { flexDirection: 'row', gap: space.sm },
  stat: { flex: 1, borderWidth: 1, borderRadius: radius.panel, padding: space.lg, gap: 2 },
  section: { gap: space.md },
  sectionHead: { flexDirection: 'row', alignItems: 'center' },
  legend: { gap: space.xs, marginTop: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stack: { gap: size.cardGap },
  trophy: { width: '31.6%', alignItems: 'center', gap: space.sm, borderRadius: radius.panel, paddingVertical: space.lg, paddingHorizontal: space.sm },
  trophyName: { textAlign: 'center', fontWeight: '600' },
  gear: { width: size.hit, height: size.hit, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
