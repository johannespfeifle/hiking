import {
  bestConnections, connectionsUrl, parseConnections, parseStops, stopsByNameUrl, stopsNearUrl,
  type Connection, type Stop,
} from '../lib/transit';
import { getJson } from './request';

const get = (url: string) => getJson(url, 'The timetable');

export const stopsNear = async (p: { lat: number; lng: number }): Promise<Stop[]> =>
  parseStops(await get(stopsNearUrl(p))).slice(0, 5);

export const stopsByName = async (name: string): Promise<Stop[]> => parseStops(await get(stopsByNameUrl(name))).slice(0, 6);

export const connections = async (from: string, to: string, at: Date, arriveBy: boolean): Promise<Connection[]> =>
  bestConnections(parseConnections(await get(connectionsUrl(from, to, at, arriveBy))), at.getTime(), arriveBy);
