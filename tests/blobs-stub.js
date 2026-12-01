// Test double for @netlify/blobs. list() returns whatever keys the test puts on
// globalThis.__KEYS, so tallyFor's dedupe runs against the real implementation.
export const getStore = () => ({
  list: async () => ({ blobs: (globalThis.__KEYS || []).map((k) => ({ key: k })) }),
  get: async () => null,
  set: async () => {},
  setJSON: async () => {},
  delete: async () => {},
});
