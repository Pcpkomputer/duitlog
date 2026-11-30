import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractExpensesFromReceipt } from '../src/receipt.js';

describe('extractExpensesFromReceipt', () => {
  it('extracts individual line items from an itemized receipt', async () => {
    const fakeFetch = async () => ({
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_receipt: true,
                  merchant: 'MULIA SWALAYAN',
                  items: [
                    { name: 'ROPPANG BUTTER SUGAR 65G', amount_idr: 1850 },
                    { name: "LADAKU BUBUK 4GR 6'S", amount_idr: 5000 },
                    { name: 'ZENLATTE TEH TARIK (2x)', amount_idr: 4200 },
                  ],
                  total_idr: 11050,
                }),
              },
            },
          ],
        };
      },
    });

    const result = await extractExpensesFromReceipt({
      imageBuffer: Buffer.from('fake-image'),
      apiKey: 'gsk_test',
      fetchImpl: fakeFetch,
    });

    assert.deepEqual(result, [
      { item: 'ROPPANG BUTTER SUGAR 65G', amountIdr: 1850 },
      { item: "LADAKU BUBUK 4GR 6'S", amountIdr: 5000 },
      { item: 'ZENLATTE TEH TARIK (2x)', amountIdr: 4200 },
    ]);
  });

  it('falls back to merchant + total when payment proof has no itemized list', async () => {
    const fakeFetch = async () => ({
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_receipt: true,
                  merchant: 'QRIS Kopi Kenangan',
                  items: [],
                  total_idr: 25000,
                }),
              },
            },
          ],
        };
      },
    });

    const result = await extractExpensesFromReceipt({
      imageBuffer: Buffer.from('qris-proof'),
      apiKey: 'gsk_test',
      fetchImpl: fakeFetch,
    });

    assert.deepEqual(result, [{ item: 'QRIS Kopi Kenangan', amountIdr: 25000 }]);
  });

  it('returns empty array for non-receipt images', async () => {
    const fakeFetch = async () => ({
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_receipt: false,
                  merchant: '',
                  items: [],
                  total_idr: 0,
                }),
              },
            },
          ],
        };
      },
    });

    const result = await extractExpensesFromReceipt({
      imageBuffer: Buffer.from('meme-image'),
      apiKey: 'gsk_test',
      fetchImpl: fakeFetch,
    });

    assert.deepEqual(result, []);
  });
});
