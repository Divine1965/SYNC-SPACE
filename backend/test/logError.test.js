import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import logError from '../src/utils/logError.js';

const originalNodeEnv = process.env.NODE_ENV;
const originalConsoleError = console.error;

afterEach(() => {
  if (originalNodeEnv === undefined) {
    delete process.env.NODE_ENV;
  } else {
    process.env.NODE_ENV = originalNodeEnv;
  }
  console.error = originalConsoleError;
});

test('production logs error metadata without exception messages or stacks', () => {
  process.env.NODE_ENV = 'production';
  const logged = [];
  console.error = (...args) => logged.push(args);
  const error = Object.assign(new Error('sensitive connection details'), { code: 'ENOTFOUND' });

  logError('Database startup failed.', error);

  assert.deepEqual(logged, [['Database startup failed.', { name: 'Error', code: 'ENOTFOUND' }]]);
});
