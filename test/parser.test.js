import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatIdr, parseExpenseLine, parseExpenses } from '../src/parser.js';

describe('parseExpenseLine', () => {
  it('parses common Indonesian shorthand amounts', () => {
    assert.deepEqual(parseExpenseLine('nasi padang 20k'), {
      item: 'nasi padang',
      amountIdr: 20000,
    });
    assert.deepEqual(parseExpenseLine('kopi susu 25rb'), {
      item: 'kopi susu',
      amountIdr: 25000,
    });
    assert.deepEqual(parseExpenseLine('parkir 5 ribu'), {
      item: 'parkir',
      amountIdr: 5000,
    });
    assert.deepEqual(parseExpenseLine('cicilan motor 1.5jt'), {
      item: 'cicilan motor',
      amountIdr: 1500000,
    });
    assert.deepEqual(parseExpenseLine('sewa kos 1,5 juta'), {
      item: 'sewa kos',
      amountIdr: 1500000,
    });
  });

  it('parses formatted IDR numbers and currency prefixes', () => {
    assert.deepEqual(parseExpenseLine('indomaret 45.500'), {
      item: 'indomaret',
      amountIdr: 45500,
    });
    assert.deepEqual(parseExpenseLine('grabcar Rp 32.000'), {
      item: 'grabcar',
      amountIdr: 32000,
    });
    assert.deepEqual(parseExpenseLine('Rp20k nasi padang'), {
      item: 'nasi padang',
      amountIdr: 20000,
    });
    assert.deepEqual(parseExpenseLine('IDR 15000 es teh'), {
      item: 'es teh',
      amountIdr: 15000,
    });
  });

  it('ignores non-expense chat lines and commands', () => {
    assert.equal(parseExpenseLine('halo semua'), null);
    assert.equal(parseExpenseLine('ketemu jam 10'), null);
    assert.equal(parseExpenseLine('!today'), null);
    assert.equal(parseExpenseLine('/help'), null);
  });
});

describe('parseExpenses', () => {
  it('parses multi-line messages and skips non-expense lines', () => {
    const result = parseExpenses('makan siang:\nnasi padang 20k\nes teh manis 5rb');
    assert.deepEqual(result, [
      { item: 'nasi padang', amountIdr: 20000 },
      { item: 'es teh manis', amountIdr: 5000 },
    ]);
  });
});

describe('formatIdr', () => {
  it('formats IDR currency cleanly', () => {
    assert.equal(formatIdr(20000), 'Rp 20.000');
  });
});
