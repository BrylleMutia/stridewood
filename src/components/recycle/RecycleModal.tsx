import React from 'react';
import { Modal, ScrollView, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { cardsText, pickedCards } from '../../logic/recycle';
import { recycleWood, type RecyclePick } from '../../state/gameLogic';
import { fadeIn, popIn } from '../../theme/motion';
import { colors } from '../../theme/tokens';
import { AppText } from '../ui/AppText';
import { Card, PillButton, TextButton, formatNumber } from '../ui/kit';
import { WoodChip } from '../ui/WoodIcon';

/**
 * "Recycle N cards?": asks before spare cards are gone for good. `picks` is
 * frozen when it opens, so the numbers confirmed are the numbers sent; if the
 * cards changed meanwhile, the server refuses all of it.
 */
export function RecycleModal({
  picks,
  busy,
  onConfirm,
  onCancel,
}: {
  picks: readonly RecyclePick[] | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const reduceMotion = useReducedMotion();
  // While the request runs, back and "Keep them" do nothing: the cards may already be gone.
  const cancel = () => {
    if (!busy) onCancel();
  };
  const wood = picks ? recycleWood(picks) : 0;
  return (
    <Modal visible={picks !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={cancel}>
      <View className="flex-1 items-center justify-center px-6 py-10" style={{ backgroundColor: colors.scrim }}>
        {picks && (
          <Animated.View
            entering={reduceMotion ? fadeIn() : popIn()}
            style={{ width: '100%', maxWidth: 360, maxHeight: '100%' }}
          >
            <Card className="px-6 pt-6 pb-2" style={{ maxHeight: '100%' }} testID="recycle-modal">
              {/* Scrolls only when large text makes it taller than the screen: the buttons always stay in view. */}
              <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ alignItems: 'center' }}>
                <AppText weight="heavy" className="text-2xl text-center" accessible accessibilityRole="header">
                  {`Recycle ${cardsText(pickedCards(picks))}?`}
                </AppText>
                <View
                  className="flex-row items-center mt-3 bg-accent-soft rounded-chip px-4 py-2"
                  accessible
                  accessibilityLabel={`You get ${formatNumber(wood)} Wood`}
                  testID="recycle-modal-wood"
                >
                  <WoodChip tone="card" className="mr-2" />
                  <AppText weight="heavy" className="text-xl">
                    +{formatNumber(wood)}
                  </AppText>
                </View>
                <AppText tone="soft" className="text-base text-center mt-3" accessible>
                  You keep one of each, all your foils and everything you’ve built. This can’t be undone.
                </AppText>
              </ScrollView>
              <PillButton
                label={busy ? 'Recycling…' : 'Recycle'}
                variant="danger"
                disabled={busy}
                onPress={onConfirm}
                testID="recycle-confirm"
                style={{ marginTop: 20 }}
              />
              <TextButton label="Keep them" onPress={cancel} testID="recycle-cancel" />
            </Card>
          </Animated.View>
        )}
      </View>
    </Modal>
  );
}
