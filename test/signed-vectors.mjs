import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import Ajv from 'ajv/dist/2020.js';

export function definitions(schema) {
  const ajv = new Ajv({ strict: true });
  ajv.compile(schema);
  return Object.fromEntries(Object.keys(schema.$defs).map(name => [name, ajv.getSchema(`${schema.$id}#/$defs/${name}`)]));
}

// These two wire formats only use unsigned safe integers.
export function jcs(value) {
  if (Array.isArray(value)) return '[' + value.map(jcs).join(',') + ']';
  if (value && typeof value === 'object')
    return '{' + Object.keys(value).sort().map(key => jcs(key) + ':' + jcs(value[key])).join(',') + '}';
  if (typeof value === 'string' && !value.isWellFormed()) throw new TypeError('unpaired surrogate');
  if (typeof value === 'number' && (!Number.isSafeInteger(value) || value < 0)) throw new TypeError('invalid integer');
  return JSON.stringify(value);
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const signingText = (domain, { sig, ...body }) => domain + jcs(body);

export function signature(seed, text) {
  const key = createPrivateKey({
    format: 'der', type: 'pkcs8', key: Buffer.from('302e020100300506032b657004220420' + seed, 'hex')
  });
  return sign(null, Buffer.from(text), key).toString('hex');
}

export function verifies(author, text, sig) {
  const key = createPublicKey({
    format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(author.slice(8), 'hex').toString('base64url') }
  });
  return verify(null, Buffer.from(text), key, Buffer.from(sig, 'hex'));
}
