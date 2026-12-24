const MAX_CENTS = 100_000_000;

// Com vírgula, ponto é milhar. Sem vírgula, 1 ou 2 dígitos depois do ponto são centavos.
const PATTERNS = [
  /^(\d+|\d{1,3}(?:\.\d{3})+),(\d{1,2})$/,
  /^(\d+)\.(\d{1,2})$/,
  /^(\d+|\d{1,3}(?:\.\d{3})+)$/,
];

/** Valor digitado em reais para centavos, sem ponto flutuante. De R$ 0,01 a R$ 1.000.000,00. */
export function parseReais(text: string): number | null {
  const trimmed = text.trim();
  const match = PATTERNS.map((pattern) => pattern.exec(trimmed)).find(Boolean);
  if (!match) return null;
  const [, reais = '', decimals = ''] = match;
  const cents = Number(reais.replaceAll('.', '')) * 100 + Number(decimals.padEnd(2, '0'));
  return cents >= 1 && cents <= MAX_CENTS ? cents : null;
}

/** `R$ 1.234,56`, com espaço comum. O `Intl` usaria um espaço inquebrável. */
export function formatReais(cents: number): string {
  const digits = String(cents).padStart(3, '0');
  const reais = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, '.');
  return `R$ ${reais},${digits.slice(-2)}`;
}
