import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractExpenseFromReceipt } from '../src/receipt.js';

describe('extractExpenseFromReceipt', () => {
  it('extracts merchant and IDR total from a receipt response', async () => {
    const fakeFetch = async () => ({
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_receipt: true,
                  item: 'Indomaret',
                  total_idr: 45500,
                }),
              },
            },
          ],
        };
      },
    });

    const result = await extractExpenseFromReceipt({
      imageBuffer: Buffer.from('fake-image'),
      apiKey: 'gsk_test',
      fetchImpl: fakeFetch,
    });

    assert.deepEqual(result, { item: 'Indomaret', amountIdr: 45500 });
  });

  it('returns null for non-receipt images', async () => {
    const fakeFetch = async () => ({
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  is_receipt: false,
                  item: '',
                  total_idr: 0,
                }),
              },
            },
          ],
        };
      },
    });

    const result = await extractExpenseFromReceipt({
      imageBuffer: Buffer.from('meme-image'),
      apiKey: 'gsk_test',
      fetchImpl: fakeFetch,
    });

    assert.equal(result, null);
  });
});
