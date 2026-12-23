import type { StopKind } from '../lib/stops';

/** 72 pixels wide, so that they are sharp at 24 points. From the Material Design Icons (Apache License 2.0). */
export const STOP_ICONS: Record<StopKind, number> = {
  train: require('../../assets/stops/train.png'),
  gondola: require('../../assets/stops/gondola.png'),
  boat: require('../../assets/stops/boat.png'),
  tram: require('../../assets/stops/tram.png'),
  bus: require('../../assets/stops/bus.png'),
};
export const ICON_SCALE = 1 / 3;
