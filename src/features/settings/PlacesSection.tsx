// WP9: places, and the user's own travel time. Free and on by default: commitments at saved places
// get the travel between them worked out with these. Google's traffic-aware times are an opt-in.
import * as Location from 'expo-location';
import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { updateSettings, type Account } from '@/lib/account';
import { addPlace, parseCoordinates, removePlace, setHome, usePlaces, type Place } from '@/lib/commitments';
import { formatDuration } from '@/lib/time';
import { Button, Card, Pill, radius, Sheet, size, space, Stepper, Text, TextField, ToggleRow, useTheme } from '@/ui';

import { placesCopy as copy } from './copy';

export function PlacesSection({ account }: { account: Account }) {
  const { theme } = useTheme();
  const uid = account.uid;
  const places = usePlaces(uid);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Place | null>(null);
  const [minutes, setMinutes] = useState(account.settings.default_travel_minutes);
  const [assist, setAssist] = useState(account.settings.commute_assist_on);
  const [note, setNote] = useState<string | null>(null);

  const save = async (patch: { default_travel_minutes?: number; commute_assist_on?: boolean }) => {
    const r = await updateSettings(uid, patch);
    setNote(r.ok ? null : r.message);
  };

  return (
    <Card>
      <Text variant="label" color="ink3" accessibilityRole="header">
        {copy.title}
      </Text>
      <Text variant="small" color="ink2">
        {copy.body}
      </Text>
      {(places.data ?? []).map((p) => (
        <Pressable
          key={p.id}
          onPress={() => setOpen(p)}
          accessibilityRole="button"
          accessibilityLabel={`${p.label}${p.isHome ? `, ${copy.home}` : ''}`}
          accessibilityHint={copy.placeHint}
          style={[styles.place, { borderColor: theme.line2 }]}
        >
          <Text style={styles.grow}>{p.label}</Text>
          {p.isHome && <Pill label={copy.home} tint="mint" />}
        </Pressable>
      ))}
      {places.data && places.data.length === 0 && (
        <Text variant="small" color="ink3">
          {copy.none}
        </Text>
      )}
      <Button label={copy.add} variant="secondary" size="md" onPress={() => setAdding(true)} />

      <Stepper
        label={copy.usual}
        value={minutes}
        min={5}
        max={180}
        step={5}
        format={formatDuration}
        onChange={(m) => {
          setMinutes(m);
          void save({ default_travel_minutes: m });
        }}
      />
      <Text variant="small" color="ink3">
        {copy.usualHint}
      </Text>
      <ToggleRow
        label={copy.assist}
        description={copy.assistHint}
        value={assist}
        onChange={(v) => {
          setAssist(v);
          void save({ commute_assist_on: v });
        }}
      />
      {note && (
        <Text variant="small" color="ink2" accessibilityLiveRegion="polite">
          {note}
        </Text>
      )}
      <AddPlaceSheet uid={uid} open={adding} onClose={() => setAdding(false)} />
      <PlaceSheet uid={uid} place={open} onClose={() => setOpen(null)} />
    </Card>
  );
}

function AddPlaceSheet({ uid, open, onClose }: { uid: string; open: boolean; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [pin, setPin] = useState('');
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [busy, setBusy] = useState<'locate' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pasted = pin.trim() ? parseCoordinates(pin) : null;
  const at = here ?? pasted;
  const valid = !!label.trim() && !!at;

  const locate = async () => {
    setBusy('locate');
    setError(null);
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      if (perm.status !== 'granted') {
        setError(copy.denied);
      } else {
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setHere({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 });
        setPin('');
      }
    } catch {
      setError(copy.noFix);
    }
    setBusy(null);
  };
  const save = async () => {
    if (!valid || !at) return;
    setBusy('save');
    const r = await addPlace(uid, { label, ...at });
    setBusy(null);
    if (!r.ok) return setError(r.reason === 'offline' ? copy.offline : copy.failed);
    setLabel('');
    setPin('');
    setHere(null);
    setError(null);
    onClose();
  };

  return (
    <Sheet visible={open} title={copy.addTitle} onClose={onClose}>
      <TextField label={copy.label} value={label} onChangeText={setLabel} placeholder={copy.labelPlaceholder} maxLength={40} autoFocus />
      <Button label={here ? copy.located : copy.useHere} variant="secondary" loading={busy === 'locate'} onPress={() => void locate()} />
      <TextField
        label={copy.pinLabel}
        value={pin}
        onChangeText={(t) => {
          setPin(t);
          setHere(null);
        }}
        placeholder="-1.2921, 36.8219"
        autoCapitalize="none"
        hint={pin.trim() && !pasted ? copy.badPin : copy.pinHint}
      />
      {at && (
        <Text variant="mono" color="ink3">
          {copy.at(at.lat, at.lng)}
        </Text>
      )}
      {error && (
        <Text variant="small" color="ink2" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      <Button label={copy.save} disabled={!valid} loading={busy === 'save'} onPress={() => void save()} />
    </Sheet>
  );
}

function PlaceSheet({ uid, place, onClose }: { uid: string; place: Place | null; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    await f();
    setBusy(false);
    onClose();
  };
  return (
    <Sheet visible={!!place} title={place?.label ?? ''} onClose={onClose}>
      {place && !place.isHome && <Button label={copy.makeHome} variant="secondary" loading={busy} onPress={() => void run(() => setHome(uid, place.id))} />}
      {place && (
        <Button label={copy.remove} variant="destructive" loading={busy} accessibilityLabel={copy.removeLabel(place.label)} onPress={() => void run(() => removePlace(place.id))} />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  place: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.hit, paddingHorizontal: space.md, borderRadius: radius.control, borderWidth: 1 },
});
