import * as engine from '../../match-engine/src/engine';
import { createFirstClassDeliveryAnalysis } from './first-class-delivery';
import { simulateRedBallBatch, type RedBallBatchMessage, type RedBallBatchRequest } from './red-ball-calibration';

self.onmessage = ({ data }: MessageEvent<RedBallBatchRequest>) => {
  const send = (message: RedBallBatchMessage) => self.postMessage(message);
  try {
    const analysis = data.setup.format === 'FC' ? createFirstClassDeliveryAnalysis(engine.describeMatchDelivery) : undefined;
    const result = simulateRedBallBatch(engine, data, completed => send({ type: 'progress', completed }), analysis?.record);
    if (analysis) result.deliveries = analysis.result();
    send({ type: 'done', result });
  } catch (error) {
    send({ type: 'error', message: error instanceof Error ? error.message : 'The batch could not finish.' });
  }
};
