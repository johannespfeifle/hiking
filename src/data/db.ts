import { openDatabaseSync } from 'expo-sqlite';
import type { Db } from './store';

export const db: Db = openDatabaseSync('hiking.db');
