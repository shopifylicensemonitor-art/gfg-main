/** "1 email", "1,200 emails" */
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

export const percent = (part: number, whole: number) => (whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0);

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
