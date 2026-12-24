import { generateKeyPairSync } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1'
});
const publicJwk = publicKey.export({ format: 'jwk' });
const privateJwk = privateKey.export({ format: 'jwk' });
const publicBytes = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(publicJwk.x, 'base64url'),
  Buffer.from(publicJwk.y, 'base64url')
]);

console.log(JSON.stringify({
  publicKey: publicBytes.toString('base64url'),
  privateKey: privateJwk.d
}, null, 2));
console.warn('Keep privateKey out of source control and set it only as a Cloudflare Worker secret.');
