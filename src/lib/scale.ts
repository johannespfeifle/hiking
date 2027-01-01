/** Around the earth at the equator, in metres. The map is flat there, and stretched more and more towards the poles. */
const AROUND = 40_075_016.686;
/** The width of the whole world at zoom 0, in screen points. The same in both map libraries. */
const WORLD = 512;
/** A number needs so much room along the scale, in screen points. */
const NUMBER = 50;

export interface Ruler {
  /** From one mark to the next, in metres and in screen points. */
  metres: number;
  size: number;
  /** How many of these steps fit. */
  steps: number;
}

/** Steps of a round distance that fill up to `room` screen points. */
export function rulerFor(zoom: number, lat: number, room: number): Ruler {
  const perPoint = (AROUND * Math.cos((lat * Math.PI) / 180)) / (WORLD * 2 ** zoom);
  const least = perPoint * Math.min(NUMBER, room / 2.5);
  const ten = 10 ** Math.floor(Math.log10(least));
  const metres = ten * (least <= ten ? 1 : least <= 2 * ten ? 2 : least <= 5 * ten ? 5 : 10);
  return { metres, size: metres / perPoint, steps: Math.floor((room * perPoint) / metres) };
}

/** The numbers along the scale, from 0 on. Only the last one has the unit, and only the ends have a number if there is no room for more. */
export function numbersOf({ metres, size, steps }: Ruler): string[] {
  const [unit, name] = metres < 1000 ? [1, 'm'] : [1000, 'km'];
  return Array.from({ length: steps + 1 }, (_, i) =>
    i === steps ? `${(i * metres) / unit} ${name}` : i === 0 || size >= NUMBER ? `${(i * metres) / unit}` : '',
  );
}
