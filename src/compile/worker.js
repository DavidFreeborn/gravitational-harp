// Runs the compiler off the main thread.
import { compileScore } from './compiler.js';

self.onmessage = (e) => {
  const { id, score, opts } = e.data;
  try {
    const result = compileScore(score, opts);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: err.message });
  }
};
