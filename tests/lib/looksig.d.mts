export type LookKinds = Record<string, Map<string, string>>;
export const CAPTURE: string;
export function addState(kinds: LookKinds, got: Record<string, string[]>, state: string): void;
export function saveLook(file: string | URL, all: Record<string, LookKinds>, add?: boolean): string;
export function diffLook(file: string | URL, all: Record<string, LookKinds>): Record<string, string[]>;
