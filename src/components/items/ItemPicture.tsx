import React, { memo } from 'react';

import type { ItemId } from '../../data/sets/types';
import { StillCanvas } from '../effects/StillCanvas';
import { ItemArt } from './ItemArt';

interface Props {
  id: ItemId;
  width: number;
  height: number;
  /** Room around the drawing. */
  pad?: number;
  /** Room left and right, when it isn't the same as above and below. */
  padX?: number;
  silhouette?: string;
  opacity?: number;
}

/**
 * An item's illustration in a canvas of its own. Every prop is a plain value, so `memo` keeps a
 * page that renders on each step from drawing all its pictures again.
 */
export const ItemPicture = memo(function ItemPicture({
  id,
  width,
  height,
  pad = 0,
  padX = pad,
  silhouette,
  opacity,
}: Props) {
  return (
    <StillCanvas style={{ width, height, opacity }}>
      <ItemArt id={id} x={padX} y={pad} width={width - padX * 2} height={height - pad * 2} silhouette={silhouette} />
    </StillCanvas>
  );
});
