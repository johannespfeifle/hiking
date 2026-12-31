import { useFocusEffect } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useCallback, useRef } from 'react';
import { getMap, setMap } from './mapState';
import { useSheetScroll } from './useSheet';

/**
 * Makes the sidebar as tall as the open page: its header, its content, and `rest` for what does not scroll. The page
 * itself cannot do that, because the navigation stretches it to whatever height the sidebar has. Give the result to the
 * list or scroll view of the page.
 */
export function useFit(rest = 0) {
  const header = useHeaderHeight();
  const content = useRef(0);
  const focused = useRef(false);
  const fit = useCallback(() => {
    const pageHeight = Math.ceil(header + content.current + rest);
    if (focused.current && content.current > 0 && pageHeight !== getMap().pageHeight) setMap({ pageHeight });
  }, [header, rest]);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      fit();
      return () => {
        focused.current = false;
      };
    }, [fit]),
  );
  /** Only for the page itself, the web version measures with it. */
  const ref = useRef<any>(null);
  return {
    ref,
    ...useSheetScroll(),
    onContentSizeChange: (_width: number, height: number) => {
      content.current = height;
      fit();
    },
  };
}
