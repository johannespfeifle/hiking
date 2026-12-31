import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';

/**
 * Makes the sidebar as tall as the content of the open page. The page itself cannot do that, because the navigation
 * stretches it to whatever height the sidebar has. Give the result to the list or scroll view of the page.
 */
/** `rest` is only needed on the phone, here it is measured. */
export function useFit(_rest = 0) {
  const ref = useRef<any>(null);
  useFocusEffect(
    useCallback(() => {
      const scroller: HTMLElement | undefined = ref.current?.getScrollableNode();
      const content = scroller?.firstElementChild as HTMLElement | null | undefined;
      const pages = document.getElementById('pages');
      if (!scroller || !content || !pages) return;
      const observer = new ResizeObserver(() => {
        // Without a height, the page is hidden. The rest of the page is what stays in place while scrolling.
        if (content.offsetHeight) pages.style.height = `${pages.clientHeight - scroller.clientHeight + content.offsetHeight}px`;
      });
      observer.observe(content);
      observer.observe(scroller); // The title above it can get a second line.
      return () => observer.disconnect();
    }, []),
  );
  return { ref };
}
