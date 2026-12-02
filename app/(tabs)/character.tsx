import { useLocalSearchParams } from 'expo-router';

import { MascotStage } from '@/features/kit';
import { YouScreen } from '@/features/you';

export default function CharacterRoute() {
  // ?mascots=tour | grid: every mood of both mascots (the WP7 design preview, like ?state= elsewhere).
  const { mascots } = useLocalSearchParams<{ mascots?: string }>();
  if (mascots === 'tour' || mascots === 'grid') return <MascotStage mode={mascots} />;
  return <YouScreen />;
}
