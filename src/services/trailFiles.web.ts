/** The browser keeps what it loaded by itself. */
export const keptSquare = async (_: string): Promise<{ data: Uint8Array; old: boolean } | null> => null;
export const keepSquare = async (_: string, __: Uint8Array) => {};
export const dropSquare = (_: string) => {};
