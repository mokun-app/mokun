export declare const RUST_ROOT: string;
export declare function isRustProductFile(name: string): boolean;
export declare function maskRustSource(text: string): string;
export declare function measureRustFunctions(
  text: string,
  minLength?: number
): Array<{ key: string; length: number }>;
export declare function rustFunctionLengths(
  root: string,
  minLength: number
): Record<string, number>;
