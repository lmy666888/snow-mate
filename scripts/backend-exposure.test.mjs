import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { test } from 'node:test';
import { exposed, lanAddresses } from './backend-exposure.mjs';
test('only addresses that other devices can use count', () => {
  const v4 = (address, internal = false) => ({ address, internal, family: 'IPv4' });
  assert.deepEqual(lanAddresses({ lo0: [v4('127.0.0.1', true)], en0: [v4('192.168.1.7'), { address: 'fe80::1', internal: false, family: 'IPv6' }], en1: [v4('169.254.3.4')] }), ['192.168.1.7']);
});
test('an open port is reported and a closed one is not', async () => {
  const server = createServer().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  assert.deepEqual(await exposed(['127.0.0.1'], [port]), [{ host: '127.0.0.1', port }]);
  await new Promise((resolve) => server.close(resolve));
  assert.deepEqual(await exposed(['127.0.0.1'], [port]), []);
});
