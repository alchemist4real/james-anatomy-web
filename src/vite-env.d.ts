/// <reference types="vite/client" />

declare module 'sql.js' {
  interface SqlStatement {
    run(params?: unknown[]): void;
    free(): void;
  }
  interface SqlDatabase {
    run(sql: string, params?: unknown[]): void;
    prepare(sql: string): SqlStatement;
    export(): Uint8Array;
    close(): void;
  }
  interface SqlJsStatic {
    Database: new () => SqlDatabase;
  }
  export default function initSqlJs(config?: {
    locateFile?: (file: string) => string;
  }): Promise<SqlJsStatic>;
}
