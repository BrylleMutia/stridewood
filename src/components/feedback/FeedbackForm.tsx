import { Feather } from '@expo/vector-icons';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Dimensions,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  TextInput,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import { CONTACT_EMAIL } from '../../data/links';
import { deviceInfo } from '../../lib/deviceInfo';
import { haptic } from '../../lib/haptics';
import { permissionStatus, type PermissionStatus } from '../../lib/notify';
import {
  FEEDBACK_KINDS,
  MESSAGE_MAX,
  NOTIFICATIONS_LABEL,
  accountRows,
  cleanMessage,
  fontScaleLabel,
  infoRows,
  isReplyEmail,
  screenLabel,
  toFeedbackInfo,
  type FeedbackKind,
  type InfoRow,
} from '../../logic/feedback';
import { stepSensorLabel, syncLabel } from '../../logic/statusLabels';
import { BackendError, getLoginFacts, sendFeedback, type BackendReason } from '../../state/backend';
import { feedbackErrorMessage } from '../../state/messages';
import { useGameStore } from '../../state/useGameStore';
import { REDUCE_MOTION, popIn } from '../../theme/motion';
import { cardShadow, colors, fonts } from '../../theme/tokens';
import { EmailField } from '../onboarding/EmailField';
import { ErrorNote } from '../onboarding/ErrorNote';
import { AppText } from '../ui/AppText';
import { Card, IconButton, PillButton, formatNumber } from '../ui/kit';
import { Tap } from '../ui/Tap';
import { useFitsBeside } from '../ui/useFitsBeside';

const MESSAGE_HEIGHT = { min: 88, max: 168 };
/** Space above a field that was scrolled into view, and the room its counter takes below it. */
const FIELD_GAP = 12;
const COUNTER_ROOM = 32;

type Field = 'message' | 'email';

/**
 * Write to the owner: kind, message, optional reply email, and everything that goes along.
 *
 * It says itself whether the message was sent, and it uses no navigation and no toasts: the
 * crash screen replaces the root layout, so neither exists there. `crash` is the error that
 * screen caught; it's listed and sent like the rest.
 */
export function FeedbackForm({ onClose, crash }: { onClose: () => void; crash?: Error }) {
  const insets = useSafeAreaInsets();
  const accountEmail = useGameStore((s) => s.accountEmail);
  const { rows, info } = useSentAlong(crash);

  const [kind, setKind] = useState<FeedbackKind>('problem');
  const [text, setText] = useState('');
  // Null until edited: the account's email can arrive after the page opened.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [emailChecked, setEmailChecked] = useState(false);
  const [error, setError] = useState<BackendReason | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<{ replyEmail: string } | null>(null);
  // A second tap can come before `sending` has rendered.
  const busy = useRef(false);

  const message = cleanMessage(text);
  const email = typedEmail ?? accountEmail ?? '';
  const replyEmail = email.trim();
  const emailOk = replyEmail === '' || isReplyEmail(replyEmail);

  const { scroll, viewport, onViewport, onFieldLayout, onFocusChange, reveal } = useRevealedField();
  const messageHeight = viewport
    ? Math.max(MESSAGE_HEIGHT.min, Math.min(MESSAGE_HEIGHT.max, viewport - FIELD_GAP - COUNTER_ROOM))
    : MESSAGE_HEIGHT.max;

  const send = async () => {
    if (busy.current || !message) return;
    if (!emailOk) {
      haptic.warning();
      setEmailChecked(true);
      reveal('email');
      return;
    }
    busy.current = true;
    setSending(true);
    setError(null);
    Keyboard.dismiss();
    try {
      const { accountId, cloud, connect } = useGameStore.getState();
      // Sending needs a login, which a first launch without a connection never got.
      if (cloud !== 'online') await connect();
      // That can replace a login that ended with a new guest: not who wrote this.
      if (accountId && useGameStore.getState().accountId !== accountId) throw new BackendError('account_changed');
      await sendFeedback({ kind, message, replyEmail, info });
      haptic.success();
      AccessibilityInfo.announceForAccessibility('Thank you. Your message was sent.');
      setSentTo({ replyEmail });
    } catch (e) {
      haptic.warning();
      setError(e instanceof BackendError ? e.reason : 'unknown');
    } finally {
      busy.current = false;
      setSending(false);
    }
  };

  if (sentTo) return <Sent replyEmail={sentTo.replyEmail} onClose={onClose} />;

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-canvas"
      style={{ paddingTop: insets.top }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      testID="feedback-form"
    >
      <ScrollView
        ref={scroll}
        className="flex-1"
        onLayout={onViewport}
        contentContainerStyle={{ paddingHorizontal: 21, paddingTop: 12, paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center">
          <IconButton icon="chevron-left" onPress={onClose} accessibilityLabel="Back" testID="feedback-back" />
          <AppText weight="heavy" className="text-2xl flex-1 ml-3" accessible accessibilityRole="header">
            Send feedback
          </AppText>
        </View>
        <AppText tone="soft" className="text-sm mt-4" accessible testID="feedback-to">
          To: {CONTACT_EMAIL}
        </AppText>

        <KindChips value={kind} onChange={setKind} />

        <View onLayout={onFieldLayout('message')} className="mt-4">
          <MessageField
            value={text}
            onChangeText={(v) => {
              setText(v);
              setError(null);
            }}
            hint={FEEDBACK_KINDS.find((k) => k.id === kind)?.hint}
            height={messageHeight}
            onFocusChange={onFocusChange('message')}
          />
        </View>

        <View onLayout={onFieldLayout('email')} className="mt-4">
          <AppText weight="strong" className="text-sm mb-2" accessible>
            Your email (optional)
          </AppText>
          <EmailField
            value={email}
            onChangeText={(v) => {
              setTypedEmail(v);
              setEmailChecked(false);
              setError(null);
            }}
            valid={isReplyEmail(replyEmail)}
            label="Your email, optional"
            onFocusChange={(focused) => {
              onFocusChange('email')(focused);
              if (!focused) setEmailChecked(true);
            }}
            testID="feedback-email"
          />
          {emailChecked && !emailOk ? (
            <ErrorNote text={feedbackErrorMessage('bad_email')} testID="feedback-email-error" />
          ) : (
            <AppText tone="soft" className="text-xs mt-2" accessible>
              Only if you’d like a reply.
            </AppText>
          )}
        </View>

        <AppText weight="heavy" className="text-lg mt-6" accessible accessibilityRole="header">
          Sent with your message
        </AppText>
        <AppText tone="soft" className="text-sm mt-1 mb-3" accessible>
          {crash ? 'So we can find what went wrong.' : 'So we know what you’re playing on.'} Your step counts aren’t
          included.
        </AppText>
        <Card className="px-4 py-1" testID="feedback-info">
          {rows.map((row, i) => (
            <SentRow key={row.label} row={row} first={i === 0} />
          ))}
        </Card>
      </ScrollView>

      <View className="px-6 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 14) + 6 }}>
        {error ? (
          <View className="mb-3">
            <ErrorNote text={feedbackErrorMessage(error)} testID="feedback-error" />
          </View>
        ) : null}
        <PillButton
          label={sending ? 'Sending…' : 'Send'}
          icon="send"
          onPress={send}
          disabled={!message || sending}
          testID="feedback-send"
        />
      </View>
    </KeyboardAvoidingView>
  );
}

/** Everything that goes along: `info` is what the phone sends, `rows` also has what the server adds. */
function useSentAlong(crash?: Error) {
  const s = useGameStore(
    useShallow((st) => ({
      playerId: st.accountId,
      packs: st.packsOpened,
      cities: st.cities.length,
      cloud: st.cloud,
      pending: st.pendingCity.length,
      sensor: st.sensor,
      accessOff: st.healthAccessOff,
    })),
  );
  const { fontScale } = useWindowDimensions();
  const [device] = useState(deviceInfo);
  const [login, setLogin] = useState<Awaited<ReturnType<typeof getLoginFacts>>>(null);
  const [notifications, setNotifications] = useState<PermissionStatus | null>(null);

  useEffect(() => {
    void permissionStatus().then(setNotifications);
  }, []);
  // Again once connected: before that there may be no login to read.
  useEffect(() => {
    let current = true;
    void getLoginFacts().then((facts) => current && setLogin(facts));
    return () => {
      current = false;
    };
  }, [s.cloud, s.playerId]);

  return useMemo(() => {
    const screen = Dimensions.get('screen');
    const info = toFeedbackInfo({
      ...device,
      screen: screenLabel(screen.width, screen.height, screen.scale),
      font_scale: fontScaleLabel(fontScale),
      sync: syncLabel(s.cloud, s.pending),
      step_sensor: stepSensorLabel(s.sensor, s.accessOff),
      notifications: notifications && NOTIFICATIONS_LABEL[notifications],
      error: crash ? String(crash) : null,
    });
    return { info, rows: [...infoRows(info), ...accountRows({ ...s, login })] };
  }, [device, fontScale, s, login, notifications, crash]);
}

/**
 * Keeps the field being written in above the keyboard: it scrolls there on focus, and again
 * when the page gets shorter because the keyboard came up.
 */
function useRevealedField() {
  const scroll = useRef<ScrollViewInstance>(null);
  const tops = useRef<Record<Field, number>>({ message: 0, email: 0 });
  const focused = useRef<Field | null>(null);
  const [viewport, setViewport] = useState(0);

  const reveal = (field: Field) =>
    scroll.current?.scrollTo({ y: Math.max(0, tops.current[field] - FIELD_GAP), animated: !REDUCE_MOTION });

  return {
    scroll,
    viewport,
    reveal,
    onViewport: (e: LayoutChangeEvent) => {
      setViewport(e.nativeEvent.layout.height);
      if (focused.current) reveal(focused.current);
    },
    onFieldLayout: (field: Field) => (e: LayoutChangeEvent) => {
      const { y } = e.nativeEvent.layout;
      // The message box can shrink for the keyboard, which moves the email field up.
      const moved = y !== tops.current[field];
      tops.current[field] = y;
      if (moved && focused.current === field) reveal(field);
    },
    onFocusChange: (field: Field) => (isFocused: boolean) => {
      if (isFocused) {
        focused.current = field;
        reveal(field);
      } else if (focused.current === field) {
        focused.current = null;
      }
    },
  };
}

/** As wide as their labels need, so all three stay on one line; under each other where that doesn't fit. */
function KindChips({ value, onChange }: { value: FeedbackKind; onChange: (kind: FeedbackKind) => void }) {
  const beside = useFitsBeside();
  return (
    <View className={beside ? 'flex-row mt-4' : 'mt-4'} style={{ gap: 8 }}>
      {FEEDBACK_KINDS.map(({ id, label }) => {
        const on = id === value;
        return (
          // Selected is a soft tint with a green edge: Send is the page's one filled button.
          <Tap
            key={id}
            onPress={() => onChange(id)}
            haptics="tick"
            selected={on}
            style={beside ? { flexGrow: 1 } : undefined}
            testID={`feedback-kind-${id}`}
            className={`min-h-[44px] px-3 py-2 rounded-chip border-2 items-center justify-center ${
              on ? 'bg-primary-soft border-primary' : 'bg-card border-card'
            }`}
            surfaceStyle={on ? undefined : cardShadow}
          >
            <AppText weight="strong" tone={on ? 'primary' : 'soft'} className="text-sm" numberOfLines={1}>
              {label}
            </AppText>
          </Tap>
        );
      })}
    </View>
  );
}

/** A box of fixed height: a long text scrolls inside it, so the line being written never leaves the screen. */
function MessageField({
  value,
  onChangeText,
  hint,
  height,
  onFocusChange,
}: {
  value: string;
  onChangeText: (v: string) => void;
  hint?: string;
  height: number;
  onFocusChange: (focused: boolean) => void;
}) {
  const focus = useSharedValue(0);
  const fieldStyle = useAnimatedStyle(() => ({
    borderColor: interpolateColor(focus.value, [0, 1], [colors.card, colors.primary.DEFAULT]),
  }));
  const change = (focused: boolean) => {
    focus.set(withTiming(focused ? 1 : 0, { duration: 160 }));
    onFocusChange(focused);
  };
  return (
    <>
      <Animated.View className="bg-card rounded-tile" style={[cardShadow, { height, borderWidth: 2 }, fieldStyle]}>
        <TextInput
          testID="feedback-message"
          accessibilityLabel="Your message"
          value={value}
          onChangeText={onChangeText}
          placeholder={hint}
          placeholderTextColor={colors.muted}
          maxLength={MESSAGE_MAX}
          multiline
          textAlignVertical="top"
          onFocus={() => change(true)}
          onBlur={() => change(false)}
          style={{
            flex: 1,
            paddingHorizontal: 14,
            paddingVertical: 12,
            fontFamily: fonts.body,
            fontSize: 16,
            color: colors.ink.DEFAULT,
          }}
        />
      </Animated.View>
      <AppText
        tone="soft"
        className="text-xs mt-1.5 text-right"
        accessible
        accessibilityLabel={`${value.length} of ${formatNumber(MESSAGE_MAX)} characters`}
        testID="feedback-count"
      >
        {formatNumber(value.length)} / {formatNumber(MESSAGE_MAX)}
      </AppText>
    </>
  );
}

/** Wraps: the player ID and large text go under their label. */
function SentRow({ row, first }: { row: InfoRow; first: boolean }) {
  return (
    <View
      className={`flex-row flex-wrap justify-between py-2.5 ${first ? '' : 'border-t border-line'}`}
      style={{ columnGap: 12 }}
      accessible
      accessibilityLabel={`${row.label}: ${row.value}`}
    >
      <AppText tone="soft" className="text-sm">
        {row.label}
      </AppText>
      <AppText weight="semi" className="text-sm">
        {row.value}
      </AppText>
    </View>
  );
}

function Sent({ replyEmail, onClose }: { replyEmail: string; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }} testID="feedback-sent">
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 28 }}>
        <Animated.View entering={popIn()}>
          <View className="w-20 h-20 rounded-full bg-primary-soft items-center justify-center">
            <Feather name="check" size={36} color={colors.primary.dark} />
          </View>
        </Animated.View>
        <AppText weight="heavy" className="text-2xl mt-5 text-center" accessible accessibilityRole="header">
          Thank you!
        </AppText>
        <AppText tone="soft" className="text-base mt-2 text-center" accessible>
          {replyEmail
            ? `Your message is on its way. If we have a question, we’ll write to ${replyEmail}.`
            : 'Your message is on its way. You didn’t add an email address, so we can’t reply.'}
        </AppText>
      </ScrollView>
      <View className="px-6 pt-3" style={{ paddingBottom: Math.max(insets.bottom, 14) + 6 }}>
        <PillButton label="Done" onPress={onClose} testID="feedback-done" />
      </View>
    </View>
  );
}
