import type { Config, DelayRange } from '../../config.ts';

export type Outcome = 'approved' | 'declined';
export type GatewayResponse = { outcome: Outcome; respondAt: Date };
export type Gateway = { submit(cardNumber: string): GatewayResponse };

type Behavior = { outcome: Outcome; speed: keyof Config['gateway'] };

// Pelo final do cartão. Qualquer outro é recusado depressa.
const BEHAVIORS: Record<string, Behavior> = {
  '0001': { outcome: 'approved', speed: 'fast' },
  '0002': { outcome: 'declined', speed: 'fast' },
  '0003': { outcome: 'approved', speed: 'slow' },
  '0004': { outcome: 'declined', speed: 'slow' },
};
const OTHER: Behavior = { outcome: 'declined', speed: 'fast' };

function draw({ minMs, maxMs }: DelayRange): number {
  return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
}

/** Gateway simulado: já sabe a resposta, mas ela só passa a valer em `respondAt`. */
export function createGateway(delays: Config['gateway']): Gateway {
  return {
    submit(cardNumber) {
      const { outcome, speed } = BEHAVIORS[cardNumber.slice(-4)] ?? OTHER;
      return { outcome, respondAt: new Date(Date.now() + draw(delays[speed])) };
    },
  };
}
