declare module 'node:sqlite' {
  export class StatementSync {
    setReturnArrays(enabled: boolean): void;
    columns(): Array<{ name: string }>;
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  }
  export class DatabaseSync {
    constructor(location: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
    close(): void;
  }
}
