import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { add } from './adder.mjs';

describe('add', () => {
  it('returns the sum', () => {
    assert.equal(add(2, 3), 5);
  });
});
