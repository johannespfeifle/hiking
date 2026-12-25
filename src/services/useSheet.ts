import { createContext, useContext, useRef, useState } from 'react';
import { Platform, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps } from 'react-native';

/** What the parts of a window know about it, see Sheet. */
export const SheetContext = createContext({
  tall: false,
  /** A swipe moves the whole window, wherever it starts. */
  low: false,
  lower: () => {},
  /** Leaves the current touch to something that scrolls. */
  leave: () => {},
});
export const useSheet = () => useContext(SheetContext);

/** How far content has to be pulled down. */
export const PULL = 30; // screen points
type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

/**
 * As in the windows of the iPhone itself: a swipe up first makes the window taller, then its content scrolls. Pulling the content down
 * at its beginning makes the window lower again. Give the result to every list or scroll view in a window. The browser scrolls as usual.
 */
export function useSheetScroll(): ScrollViewProps {
  const { tall, low, lower, leave } = useSheet();
  const [scrolled, setScrolled] = useState(false);
  const fromStart = useRef(false);
  if (Platform.OS === 'web') return {};
  const scrolls = !low || scrolled;
  const settle = (e: ScrollEvent) => setScrolled(e.nativeEvent.contentOffset.y > 1);
  return {
    scrollEnabled: scrolls,
    onTouchStart: () => scrolls && leave(),
    onScrollBeginDrag: (e) => {
      fromStart.current = e.nativeEvent.contentOffset.y <= 1;
    },
    onScrollEndDrag: (e) => {
      if (tall && fromStart.current && e.nativeEvent.contentOffset.y < -PULL) lower();
      settle(e);
    },
    onMomentumScrollEnd: settle,
  };
}
