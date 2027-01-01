/** Around the earth at the equator, in metres. The map is flat there, and stretched more and more towards the poles. */
const AROUND = 40_075_016.686;
/** The width of the whole world at zoom 0, in screen points. The same in both map libraries. */
const WORLD = 512;

/** The longest round distance that fits into `room` screen points, in metres, and how many points it takes. */
export function scaleFor(zoom: number, lat: number, room: number): { metres: number; size: number } {
  const perPoint = (AROUND * Math.cos((lat * Math.PI) / 180)) / (WORLD * 2 ** zoom);
  const most = perPoint * room;
  const ten = 10 ** Math.floor(Math.log10(most));
  const metres = ten * (most >= 5 * ten ? 5 : most >= 2 * ten ? 2 : 1);
  return { metres, size: Math.round(metres / perPoint) };
}

export const scaleText = (metres: number) => (metres < 1000 ? `${metres} m` : `${metres / 1000} km`);
