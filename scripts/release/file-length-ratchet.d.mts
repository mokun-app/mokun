export declare const REPO_ROOT: string;
export declare const FILE_LENGTH_THRESHOLD: number;
export declare const FILE_LENGTH_WAIVER_AT: number;
export declare const FILE_LENGTH_BASELINE_PATH: string;
export declare function measureFileLengths(threshold?: number): Record<string, number>;
export declare function baselinedFileLengths(): Record<string, number>;
