// 產生 Key Attestation 測試憑證鏈（#59）：node packages/shared/test/fixtures/attestation/gen.js（需要 openssl）
// 結構仿 Android：測試根（RSA-2048，代替 Google RSA 根）→ 中間（EC P-256）→ 葉（EC P-256，含 KeyDescription 擴充）
// 輸出 chains.json：hardware（TEE）、strongbox、software（軟體金鑰庫）、wrongChallenge、imported（origin≠GENERATED）
// 以及測試根公鑰；竄改與錯誤的根由測試本身變造。這些都是測試用的假憑證，不是真的 Google 憑證。
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const H = 'household-attest-0001';
const D = 'device-attest-0001';
const DEV_PUB = 'X25519-device-pub-for-tests';
const challenge = crypto.createHash('sha256').update(`attest|v1|${H}|${D}|${DEV_PUB}`).digest();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'attest-'));
const ossl = (...a) => execFileSync('openssl', a, { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'] });

// DER helpers
const len = (n) => (n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]));
const tlv = (tag, body) => Buffer.concat([Buffer.isBuffer(tag) ? tag : Buffer.from([tag]), len(body.length), body]);
const int = (n) => tlv(0x02, Buffer.from(n === 0 ? [0] : n < 128 ? [n] : [n >> 8, n & 255]));
const enumv = (n) => tlv(0x0a, Buffer.from([n]));
const oct = (b) => tlv(0x04, b);
const seq = (...x) => tlv(0x30, Buffer.concat(x));
const ctx = (tagNum, body) => {
  // [tagNum] EXPLICIT，高標籤號
  const t = [];
  let n = tagNum;
  t.unshift(n & 0x7f);
  n >>= 7;
  while (n) { t.unshift((n & 0x7f) | 0x80); n >>= 7; }
  return tlv(Buffer.from([0xbf, ...t]), body);
};
function keyDescription({ level, chal, origin, where }) {
  const auth = seq(ctx(702, int(origin)), ctx(704, seq(oct(Buffer.alloc(32, 1)), tlv(0x01, Buffer.from([0xff])), enumv(0))));
  const empty = seq();
  return seq(int(300), enumv(level), int(300), enumv(level), oct(chal), oct(Buffer.alloc(0)), where === 'sw' ? auth : empty, where === 'sw' ? empty : auth);
}

ossl('genrsa', '-out', 'root.key', '2048');
ossl('req', '-new', '-x509', '-key', 'root.key', '-sha256', '-days', '7300', '-subj', '/serialNumber=test-root-0001', '-out', 'root.pem');
ossl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', 'int.key');
ossl('req', '-new', '-key', 'int.key', '-subj', '/serialNumber=test-intermediate/title=TEE', '-out', 'int.csr');
fs.writeFileSync(path.join(tmp, 'ca.ext'), 'basicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign\n');
ossl('x509', '-req', '-in', 'int.csr', '-CA', 'root.pem', '-CAkey', 'root.key', '-set_serial', '0x1001', '-days', '7300', '-sha256', '-extfile', 'ca.ext', '-out', 'int.pem');

const der = (pem) => Buffer.from(ossl('x509', '-in', pem, '-outform', 'DER')).toString('base64url');
function leaf(name, desc, serial) {
  ossl('ecparam', '-name', 'prime256v1', '-genkey', '-noout', '-out', `${name}.key`);
  ossl('req', '-new', '-key', `${name}.key`, '-subj', '/CN=Android Keystore Key', '-out', `${name}.csr`);
  fs.writeFileSync(path.join(tmp, `${name}.ext`), `keyUsage=critical,digitalSignature\n1.3.6.1.4.1.11129.2.1.17=DER:${desc.toString('hex')}\n`);
  ossl('x509', '-req', '-in', `${name}.csr`, '-CA', 'int.pem', '-CAkey', 'int.key', '-set_serial', serial, '-days', '7300', '-sha256', '-extfile', `${name}.ext`, '-out', `${name}.pem`);
  const pub = crypto.createPublicKey(fs.readFileSync(path.join(tmp, `${name}.key`))).export({ format: 'jwk' });
  const point = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]);
  return { chain: [der(`${name}.pem`), der('int.pem'), der('root.pem')], publicKey: point.toString('base64url') };
}

const out = {
  note: '測試用假憑證（#59），由 gen.js 產生；不是 Google 憑證',
  householdId: H, deviceId: D, devicePub: DEV_PUB,
  root: Buffer.from(ossl('x509', '-in', 'root.pem', '-pubkey', '-noout').toString().replace(/-----[^-]+-----|\s/g, ''), 'base64').toString('base64'),
  hardware: leaf('hw', keyDescription({ level: 1, chal: challenge, origin: 0 }), '0x2001'),
  strongbox: leaf('sb', keyDescription({ level: 2, chal: challenge, origin: 0 }), '0x2002'),
  software: leaf('sw', keyDescription({ level: 0, chal: challenge, origin: 0, where: 'sw' }), '0x2003'),
  wrongChallenge: leaf('wc', keyDescription({ level: 1, chal: Buffer.alloc(32, 7), origin: 0 }), '0x2004'),
  imported: leaf('im', keyDescription({ level: 1, chal: challenge, origin: 2 }), '0x2005'),
};
fs.writeFileSync(path.join(__dirname, 'chains.json'), `${JSON.stringify(out, null, 2)}\n`);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('wrote chains.json');
