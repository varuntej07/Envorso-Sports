export const money = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
