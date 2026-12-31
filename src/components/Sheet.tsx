import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LayoutAnimation, PanResponder, Platform, ScrollView, View, type PanResponderGestureState, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { whereTo } from '../lib/sheet';
import { SheetContext, useSheetScroll } from '../services/useSheet';
import { Handle } from './Menu';

const WEB = Platform.OS === 'web';
const MIN = 40;

const animate = () => {
  if (!WEB) LayoutAnimation.configureNext(LayoutAnimation.create(180, 'easeInEaseOut', 'opacity'));
};

/**
 * The window over the map. It follows the finger, and then becomes as tall as the screen, as low as usual, or small. On the phone the swipe
 * can start anywhere in it, see useSheetScroll. In the browser only at its title, and there is a button too, see TallButton.
 * Only this part is drawn again while the finger moves, not what is in the window or the map.
 */
export function Sheet({ swipes, button, tall, onTall, onSmaller, max, onHeight, style, children }: {
  swipes: boolean;
  /** The title of the window has a button, see Handle. */
  button: boolean;
  tall: boolean;
  onTall: (tall: boolean) => void;
  onSmaller: () => void;
  max: () => number;
  /** Called whenever the height changed, but not while the finger still moves it. */
  onHeight: (height: number) => void;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const height = useRef(0);
  const left = useRef(false);
  const now = useRef({ swipes, tall, onTall, onSmaller, max });
  useEffect(() => {
    now.current = { swipes, tall, onTall, onSmaller, max };
  });
  // Read while a finger moves, not while drawing. Must stay the same during a swipe.
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() => {
    let start = 0;
    let low = 0;
    let movedAt = 0;
    const at = (g: PanResponderGestureState) => Math.min(now.current.max(), Math.max(MIN, start - g.dy));
    const end = (_: unknown, g: PanResponderGestureState) => {
      const { tall: was, onTall: setTall, onSmaller: makeSmall } = now.current;
      // A finger that rests before it lets go does not throw the window.
      const speed = Date.now() - movedAt < 100 ? g.vy : 0;
      const to = whereTo({ height: at(g), low, max: now.current.max(), tall: was, speed });
      if (to !== 'small') animate();
      setDragged(null);
      if (to === 'small') makeSmall();
      else if (was !== (to === 'tall')) setTall(to === 'tall');
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => now.current.swipes && !left.current && Math.abs(g.dy) > 5 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start = height.current;
        if (!now.current.tall) low = start;
        low = Math.min(low || start / 2, now.current.max());
      },
      onPanResponderMove: (_, g) => {
        movedAt = Date.now();
        setDragged(at(g));
      },
      onPanResponderRelease: end,
      onPanResponderTerminate: end,
    }).panHandlers;
  });
  const change = (to: boolean) => {
    animate();
    onTall(to);
  };
  const sheet = useMemo(() => ({
    tall,
    low: swipes && !tall,
    lower: () => {
      animate();
      now.current.onTall(false);
    },
    leave: () => {
      left.current = true;
    },
  }), [tall, swipes]);

  return (
    <View
      {...(!WEB && pan)}
      onTouchStartCapture={() => {
        left.current = false;
      }}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
        if (dragged === null) onHeight(height.current);
      }}
      style={[
        style,
        dragged !== null && { maxHeight: dragged },
        dragged !== null && (WEB ? ({ minHeight: dragged, transitionDuration: '0ms' } as object) : { height: dragged, flexGrow: 0 }),
      ]}
    >
      <SheetContext.Provider value={sheet}>{children}</SheetContext.Provider>
      {swipes && <Handle tall={tall} button={button} onPress={() => change(!tall)} pan={WEB ? pan : undefined} />}
    </View>
  );
}

/** What scrolls in a window that is not a page. Pages use useFit. */
export function SheetScroll(props: ScrollViewProps) {
  return <ScrollView {...useSheetScroll()} {...props} />;
}
