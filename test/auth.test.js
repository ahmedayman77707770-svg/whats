const test = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const { isValidBearerToken, isValidMetaSignature } = require('../src/auth');

test('Bearer auth accepts only the configured token', () => {
  assert.equal(isValidBearerToken('secret', 'Bearer secret'), true);
  assert.equal(isValidBearerToken('secret', 'Bearer wrong'), false);
  assert.equal(isValidBearerToken('secret', 'Basic secret'), false);
  assert.equal(isValidBearerToken('', 'Bearer secret'), false);
});

test('Meta webhook signature is checked against the exact raw body', () => {
  const secret = 'meta-app-secret';
  const body = Buffer.from('{"entry":[]}');
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

  assert.equal(isValidMetaSignature(secret, signature, body), true);
  assert.equal(isValidMetaSignature(secret, signature, Buffer.from('{"entry":[]} ')), false);
  assert.equal(isValidMetaSignature(secret, 'sha256=invalid', body), false);
  assert.equal(isValidMetaSignature('', signature, body), false);
});
