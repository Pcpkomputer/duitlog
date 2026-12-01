import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useSqliteAuthState } from '../src/auth-store.js';

describe('useSqliteAuthState', () => {
  it('persists creds and Signal keys atomically in SQLite', async () => {
    const auth = await useSqliteAuthState(':memory:');
    try {
      assert.ok(auth.state.creds.registrationId);

      await auth.saveCreds();

      await auth.state.keys.set({
        'pre-key': {
          '1': { keyPair: { public: Buffer.from([1, 2, 3]), private: Buffer.from([4, 5, 6]) } },
        },
        session: {
          '628123.0': { data: Buffer.from('session-bytes') },
        },
      });

      const loadedPreKeys = await auth.state.keys.get('pre-key', ['1', '2']);
      assert.ok(loadedPreKeys['1']);
      assert.deepEqual(Buffer.from(loadedPreKeys['1'].keyPair.public), Buffer.from([1, 2, 3]));
      assert.equal(loadedPreKeys['2'], null);

      const loadedSessions = await auth.state.keys.get('session', ['628123.0']);
      assert.deepEqual(Buffer.from(loadedSessions['628123.0'].data), Buffer.from('session-bytes'));

      // Delete key by setting null/undefined
      await auth.state.keys.set({
        'pre-key': {
          '1': null,
        },
      });
      const afterDelete = await auth.state.keys.get('pre-key', ['1']);
      assert.equal(afterDelete['1'], null);
    } finally {
      auth.close();
    }
  });
});
