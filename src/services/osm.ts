import { APP_NAME, getJson } from './request';

let pause: Promise<unknown> = Promise.resolve();

/** For questions the app asks by itself: OpenStreetMap allows one a second. */
export async function askOsm(url: string, service: string) {
  const turn = pause;
  pause = turn.then(() => new Promise((ok) => setTimeout(ok, 1100)));
  await turn;
  return getJson(url, service, APP_NAME);
}
