import { useWindowDimensions } from 'react-native';

/** Screen width, per unit of font scale, below which text no longer fits beside other things in a row. */
const MIN_WIDTH = 325;

/**
 * False on a narrow phone or with a large font size: put the row's parts under
 * each other then. For a row with a flexible text (`flex-1`), which would be
 * squeezed to a few letters per line; two plain texts only need `flex-wrap`.
 */
export function useFitsBeside(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return width / fontScale >= MIN_WIDTH;
}
