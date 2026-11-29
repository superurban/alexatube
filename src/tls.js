import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { config } from './config.js';

/**
 * HTTPS-Listener (Standard-Port 3443) für die lokale Web-Verwaltung.
 * Zertifikat: TLS_CERT/TLS_KEY, sonst wird einmalig ein selbstsigniertes in data/tls/ erzeugt
 * (gültig für localhost, Hostname und alle lokalen IPs).
 */
function selfSigned() {
  const dir = path.join(config.dataDir, 'tls');
  const cert = path.join(dir, 'cert.pem');
  const key = path.join(dir, 'key.pem');
  if (fs.existsSync(cert) && fs.existsSync(key)) return { cert, key };
  fs.mkdirSync(dir, { recursive: true });
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && !i.internal).map((i) => `IP:${i.address}`);
  const san = ['DNS:localhost', `DNS:${os.hostname()}`, 'IP:127.0.0.1', ...ips].join(',');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-subj', '/CN=alexatube',
    '-addext', `subjectAltName=${san}`, '-keyout', key, '-out', cert], { stdio: 'pipe' });
  fs.chmodSync(key, 0o600);
  console.log(`Self-signed certificate created in ${dir} (${san})`);
  return { cert, key };
}

export function startTls(app) {
  if (!config.tlsPort) return;
  try {
    const { cert, key } = config.tlsCert && config.tlsKey ? { cert: config.tlsCert, key: config.tlsKey } : selfSigned();
    https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, app).listen(config.tlsPort, () =>
      console.log(`HTTPS listening on port ${config.tlsPort} (web admin: https://<ip>:${config.tlsPort}/admin/)`));
  } catch (e) {
    console.warn('HTTPS not started:', (e.stderr?.toString() || e.message).split('\n')[0], '– is openssl installed?');
  }
}
