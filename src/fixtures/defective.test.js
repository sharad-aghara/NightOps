import { expect, test } from 'vitest';
import { add } from './defective.js';

test('add function should add correctly', () => {
  expect(add(1, 2)).toBe(3);
});
