import * as engine from '../../match-engine/src/engine';
import type { DeliveryInningsEngine } from './delivery-innings';
import { simulateDistribution, type DistributionMessage, type DistributionRequest } from './delivery-distribution';

self.onmessage = (event: MessageEvent<DistributionRequest>) => {
  const send = (value: DistributionMessage) => self.postMessage(value);
  try {
    const result = simulateDistribution(engine as unknown as DeliveryInningsEngine, event.data,
      completed => send({ type: 'progress', completed }));
    send({ type: 'done', result });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : 'The innings batch could not finish.' });
  }
};
