declare module '*.css';
declare module 'sql.js/dist/sql-wasm-browser.js' {
  import initSqlJs from 'sql.js';
  export type { Database } from 'sql.js';
  export default initSqlJs;
}
