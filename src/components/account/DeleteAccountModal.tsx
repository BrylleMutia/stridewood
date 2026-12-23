import React from 'react';
import { Modal, ScrollView, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { fadeIn, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, PillButton, TextButton } from '../ui/kit';

/**
 * "Delete your account?": the last stop before everything the player has is gone.
 * `email` is null for a guest.
 */
export function DeleteAccountModal({
  email,
  visible,
  busy,
  onConfirm,
  onCancel,
}: {
  email: string | null;
  visible: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduceMotion = useReducedMotion();
  // While the request runs, back and "Keep my account" do nothing: it may already be gone.
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={cancel}>
      <View className="flex-1 items-center justify-center px-6 py-10" style={{ backgroundColor: colors.scrim }}>
        {visible && (
          <Animated.View
            entering={reduceMotion ? fadeIn() : popIn()}
            style={{ width: '100%', maxWidth: 360, maxHeight: '100%' }}
          >
            <Card className="px-6 pt-6 pb-2" style={{ maxHeight: '100%' }} testID="delete-account-modal">
              {/* Scrolls only when large text makes it taller than the screen: the buttons always stay in view. */}
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ alignItems: 'center' }}>
                <AppText weight="heavy" className="text-2xl text-center" accessible accessibilityRole="header">
                  Delete your account?
                </AppText>
                <AppText tone="soft" className="text-base text-center mt-3" accessible>
                  Your cities, cards, Wood and step history will be deleted.
                </AppText>
                {email && (
                  <AppText tone="soft" className="text-base text-center mt-3" accessible>
                    {`This also removes ${email} from Stridewood.`}
                  </AppText>
                )}
                <AppText weight="strong" className="text-base text-center mt-3" accessible>
                  This can’t be undone.
                </AppText>
              </ScrollView>
              <PillButton
                label={busy ? 'Deleting…' : 'Delete account'}
                variant="danger"
                disabled={busy}
                onPress={onConfirm}
                testID="delete-account-confirm"
                style={{ marginTop: 20 }}
              />
              <TextButton label="Keep my account" onPress={cancel} testID="delete-account-cancel" />
            </Card>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}
