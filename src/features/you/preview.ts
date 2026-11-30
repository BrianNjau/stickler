// Design states for the You screen (?state=new | mid | high), as POLISH.md asks: a brand-new account,
// mid-progress, and a high level with most trophies. Fixtures shaped exactly like fn_player's answer;
// the live screen never reads these.
import type { Player, Trophy } from '@/lib/progress';

const BADGES: Omit<Trophy, 'earnedOn'>[] = [
  { key: 'first_block', title: 'Hello, World', description: 'Clear your first block', xp: 100 },
  { key: 'clean_block', title: 'Monk Mode', description: 'Clear a timed block with zero drifts', xp: 100 },
  { key: 'combo3', title: 'On Fire (Metaphorically)', description: 'Reach a x3 focus combo', xp: 100 },
  { key: 'full_day', title: 'Full Send', description: 'Clear every block in a day', xp: 100 },
  { key: 'streak3', title: 'Warming Up', description: 'Three-day streak', xp: 100 },
  { key: 'streak10', title: 'Unbreakable', description: 'Ten-day streak', xp: 150 },
  { key: 'streak30', title: 'Certified Habit', description: 'Thirty-day streak', xp: 300 },
  { key: 'receipts10', title: 'Brain Receipts', description: 'Log ten things you learned', xp: 100 },
  { key: 'comeback5', title: 'Comeback Kid', description: 'Snap back from distraction five times', xp: 100 },
  { key: 'preflight10', title: 'Pre-flight Pro', description: 'Pass ten pre-flight inspections', xp: 100 },
  { key: 'hours10', title: 'Deep Diver', description: 'Ten hours of timed focus', xp: 150 },
  { key: 'hours100', title: 'Centurion', description: 'One hundred hours of timed focus', xp: 500 },
  { key: 'keystone1', title: 'Officially Official', description: 'Hit your first keystone milestone', xp: 250 },
  { key: 'keystone5', title: 'Collector', description: 'Five keystone milestones', xp: 500 },
];
const badges = (earned: string[]) => BADGES.map((b) => ({ ...b, earnedOn: earned.includes(b.key) ? '2026-11-20' : null }));
const skills = (xp: [number, number][]) =>
  ['Theory', 'Application', 'Recall', 'Exam technique'].map((label, i) => ({ key: label.toLowerCase(), label, xp: xp[i]?.[0] ?? 0, xp7d: xp[i]?.[1] ?? 0 }));

export type YouPreviewState = 'new' | 'mid' | 'high';
export const parseYouState = (s: unknown): YouPreviewState | null => (s === 'new' || s === 'mid' || s === 'high' ? s : null);

export const youPreview: Record<YouPreviewState, Player> = {
  new: {
    xp: 0, xpToday: 0, level: 1, levelFloor: 0, levelNext: 100, streak: 0, tokens: 0,
    focusMinutes: 0, bestCombo: 0, blocks: 0, cleanBlocks: 0, receipts: 0,
    skills: skills([]), badges: badges([]),
  },
  mid: {
    xp: 1240, xpToday: 95, level: 5, levelFloor: 1000, levelNext: 1500, streak: 6, tokens: 3,
    focusMinutes: 41 * 60 + 30, bestCombo: 4, blocks: 17, cleanBlocks: 12, receipts: 7,
    skills: skills([[420, 60], [310, 35], [180, 0], [95, 15]]),
    badges: badges(['first_block', 'clean_block', 'combo3', 'full_day', 'streak3', 'comeback5', 'preflight10']),
  },
  high: {
    xp: 11_380, xpToday: 210, level: 15, levelFloor: 10_500, levelNext: 12_000, streak: 34, tokens: 9,
    focusMinutes: 162 * 60, bestCombo: 8, blocks: 141, cleanBlocks: 118, receipts: 52,
    skills: skills([[3_900, 240], [3_100, 180], [2_250, 120], [1_620, 95]]),
    badges: badges(['first_block', 'clean_block', 'combo3', 'full_day', 'streak3', 'streak10', 'streak30', 'receipts10', 'comeback5', 'preflight10', 'hours10', 'hours100', 'keystone1']),
  },
};
