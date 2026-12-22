import React from 'react';

import { colors } from '../../theme/tokens';
import { ProgressRing } from '../ui/ProgressRing';

const LAPS = [colors.primary.dark, colors.primary.light] as const;

type Props = Omit<React.ComponentProps<typeof ProgressRing>, 'laps' | 'track' | 'color'>;

/** The daily goal's ring, the same on Home's steps card and in the "Daily goal reached!" popup. */
export function GoalRing(props: Props) {
  return <ProgressRing {...props} track={colors.primary.soft} laps={LAPS} />;
}
