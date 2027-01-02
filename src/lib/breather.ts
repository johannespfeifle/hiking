/** Milliseconds of work, after which the app may draw and react. */
const TURN = 24;

/** For long work, which calls the result again and again. Now and then, that lets the app draw and react. */
export function breather(): () => Promise<void> {
  let turn = Date.now();
  return async () => {
    if (Date.now() - turn < TURN) return;
    await new Promise((ok) => setTimeout(ok, 0));
    turn = Date.now();
  };
}
