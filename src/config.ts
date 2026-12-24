export type DelayRange = { minMs: number; maxMs: number };

export type Config = {
  databaseUrl: string;
  host: string;
  port: number;
  partnerApiKey: string;
  gateway: { fast: DelayRange; slow: DelayRange };
  paymentPollMs: number;
};

// Os padrões são o modo do avaliador. A faixa rápida fica abaixo de 5 s de propósito: o
// participante precisa ver "confirmado" em até 5 s contados da compra, já com a gravação feita.
const DEFAULT_FAST = '2000-4000';
const DEFAULT_SLOW = '31000-38000';

function parseRange(name: string, value: string): DelayRange {
  const match = /^(\d+)-(\d+)$/.exec(value);
  const minMs = Number(match?.[1]);
  const maxMs = Number(match?.[2]);
  if (!match || minMs > maxMs) {
    throw new Error(`${name} inválido: "${value}". Esperado: "mínimo-máximo" em milissegundos.`);
  }
  return { minMs, maxMs };
}

function parsePositiveInt(name: string, value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} inválido: "${value}". Esperado: inteiro maior que zero.`);
  }
  return parsed;
}

/** Único lugar do projeto que lê variáveis de ambiente. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL não definida. Esperado: endereço de um banco PostgreSQL.');
  }
  return {
    databaseUrl,
    host: env.HOST ?? '0.0.0.0',
    port: parsePositiveInt('PORT', env.PORT ?? '4700'),
    partnerApiKey: env.PARTNER_API_KEY ?? 'catraca-parceiro-local',
    gateway: {
      fast: parseRange('GATEWAY_FAST_MS', env.GATEWAY_FAST_MS ?? DEFAULT_FAST),
      slow: parseRange('GATEWAY_SLOW_MS', env.GATEWAY_SLOW_MS ?? DEFAULT_SLOW),
    },
    paymentPollMs: parsePositiveInt('PAYMENT_POLL_MS', env.PAYMENT_POLL_MS ?? '200'),
  };
}
