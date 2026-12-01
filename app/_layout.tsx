import { BricolageGrotesque_600SemiBold } from '@expo-google-fonts/bricolage-grotesque/600SemiBold';
import { BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque/800ExtraBold';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono/500Medium';
import { IBMPlexMono_600SemiBold } from '@expo-google-fonts/ibm-plex-mono/600SemiBold';
import { IBMPlexSans_400Regular } from '@expo-google-fonts/ibm-plex-sans/400Regular';
import { IBMPlexSans_500Medium } from '@expo-google-fonts/ibm-plex-sans/500Medium';
import { IBMPlexSans_600SemiBold } from '@expo-google-fonts/ibm-plex-sans/600SemiBold';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import {
  DarkTheme,
  DefaultTheme,
  router,
  Stack,
  ThemeProvider as NavThemeProvider,
  type Href,
  type Theme as NavTheme,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { BrandSplash } from '@/features/onboarding';
import { CelebrationLayer } from '@/features/progress';
import { SessionLayer } from '@/features/session';
import { loadAccount, useAccount } from '@/lib/account';
import { startAuth, takePendingRoute, useAuth } from '@/lib/auth';
import { queryClient, useOutboxUser } from '@/lib/day';
import { useIntroSeen } from '@/lib/firstRun';
import { markActive } from '@/lib/activity';
import { LineKeeper } from '@/lib/lines';
import { PaceKeeper } from '@/lib/pace';
import { useSoundsOn } from '@/lib/prefs';
import { useSessionEngine } from '@/lib/session';
import { MascotPrefsProvider, palette, setSoundsEnabled, ThemeProvider, type, useReducedMotion } from '@/ui';

SplashScreen.preventAutoHideAsync().catch(() => {});

function navTheme(isDark: boolean): NavTheme {
  const base = isDark ? DarkTheme : DefaultTheme;
  const c = isDark ? palette.dark : palette.light;
  return {
    ...base,
    colors: { ...base.colors, primary: c.ink, background: c.ground, card: c.surface, text: c.ink, border: c.line, notification: c.snitch },
  };
}

export default function RootLayout() {
  const isDark = useColorScheme() === 'dark';
  const [loaded, error] = useFonts({
    [type.display]: BricolageGrotesque_800ExtraBold,
    [type.heading]: BricolageGrotesque_600SemiBold,
    [type.body]: IBMPlexSans_400Regular,
    [type.bodyMed]: IBMPlexSans_500Medium,
    [type.bodyBold]: IBMPlexSans_600SemiBold,
    [type.mono]: IBMPlexMono_500Medium,
    [type.monoBold]: IBMPlexMono_600SemiBold,
  });
  const settled = loaded || !!error;
  const introSeen = useIntroSeen();
  const reduced = useReducedMotion();
  const { status, user } = useAuth();
  const { account } = useAccount();
  const [splashDone, setSplashDone] = useState(false);
  const endSplash = useCallback(() => setSplashDone(true), []);

  useEffect(() => startAuth(), []);

  // The signed-in user's profile + settings, for Settings, first-run and the mascot dials.
  const uid = user?.id ?? null;
  useEffect(() => {
    loadAccount(uid);
  }, [uid]);
  // Writes queued while offline belong to the user who made them.
  useOutboxUser(uid);
  // The session engine: the clock, notifications, the drift guard. Only for a signed-in user.
  useSessionEngine(status === 'ready' ? uid : null);
  // Settings → Sounds (a device preference). The iOS silent switch is respected regardless.
  const soundsOn = useSoundsOn();
  useEffect(() => setSoundsEnabled(soundsOn), [soundsOn]);

  // One-shot landing after sign-in, e.g. a new trial goes to goal intake rather than Today.
  useEffect(() => {
    if (status !== 'ready') return;
    const next = takePendingRoute();
    if (next) router.replace(next as Href);
  }, [status]);

  useEffect(() => {
    if (error) console.warn('[fonts] brand fonts failed to load; using system fonts.', error);
    // The JS brand splash (same image, same ink) is on screen by now, so the hand-off is seamless.
    if (settled) SplashScreen.hideAsync().catch(() => {});
  }, [settled, error]);

  // Hold the native splash until fonts settle so nothing reflows. A load failure still renders, in system fonts.
  if (!settled) return null;

  const signedOut = status === 'signedOut';
  const mascotPrefs = {
    snitchIntensity: account?.settings.snitch_intensity ?? 2,
    humourLevel: account?.settings.humour_level ?? 2,
  };

  return (
    // Every touch anywhere counts as activity (Nimbus naps after ten idle minutes).
    <GestureHandlerRootView style={styles.fill} onTouchStart={markActive} onPointerDown={markActive}>
      <QueryClientProvider client={queryClient}>
      <ThemeProvider fontsReady={loaded}>
        <MascotPrefsProvider value={mascotPrefs}>
          <NavThemeProvider value={navTheme(isDark)}>
            <StatusBar style={!splashDone || isDark ? 'light' : 'dark'} />
            {/* Until the persisted session is restored there is nothing honest to route to; the splash covers it. */}
            {status !== 'loading' && (
              <Stack screenOptions={{ headerShown: false, animation: reduced ? 'none' : 'default' }}>
                {/* Auth-aware routing: each state can reach only its own screens, so nothing strands the user. */}
                <Stack.Protected guard={signedOut && !introSeen}>
                  <Stack.Screen name="intro" />
                </Stack.Protected>
                <Stack.Protected guard={signedOut && introSeen}>
                  <Stack.Screen name="sign-in" />
                  <Stack.Screen name="verify" />
                </Stack.Protected>
                <Stack.Protected guard={status === 'needsProfile'}>
                  <Stack.Screen name="welcome" />
                </Stack.Protected>
                <Stack.Protected guard={status === 'ready'}>
                  <Stack.Screen name="(tabs)" />
                  {/* The session is full-screen and always dark: no tab bar, no FAB. */}
                  <Stack.Screen name="session" options={{ presentation: 'fullScreenModal', animation: reduced ? 'none' : 'fade' }} />
                </Stack.Protected>
                <Stack.Screen name="auth/callback" />
              </Stack>
            )}
            {/* The session's questions (pre-flight, check-in, receipt, attention, snap-out), over any screen. */}
            {status === 'ready' && <SessionLayer />}
            {/* WP8: pace computed on the device; behind-pace and sweep notices planned ahead. */}
            {status === 'ready' && <PaceKeeper uid={uid} />}
            {/* WP7: the mascots' line history (cross-device cooldowns) and the goal's domain. */}
            {status === 'ready' && <LineKeeper uid={uid} />}
            {/* Level-ups and trophies the server recorded, each shown once. */}
            {status === 'ready' && <CelebrationLayer />}
            {!splashDone && <BrandSplash ready={status !== 'loading'} onDone={endSplash} />}
          </NavThemeProvider>
        </MascotPrefsProvider>
      </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
