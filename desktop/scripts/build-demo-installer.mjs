import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { BlockList, isIPv4 } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arch, build, Platform } from 'electron-builder';

const projectDir = fileURLToPath(new URL('../', import.meta.url));
const { apiBaseUrl } = JSON.parse(await readFile(join(projectDir, 'app-config.json'), 'utf8'));
const apiUrl = new URL(apiBaseUrl);
const tailscaleAddresses = new BlockList();
tailscaleAddresses.addSubnet('100.64.0.0', 10);

if (apiUrl.protocol !== 'https:' || !isIPv4(apiUrl.hostname) ||
    !tailscaleAddresses.check(apiUrl.hostname) || apiUrl.origin !== apiUrl.href.replace(/\/$/, '')) {
  throw new Error('Set apiBaseUrl to the HTTPS origin of the Tailscale IPv4 address before running dist:demo.');
}

const certDir = join(projectDir, '..', 'server', 'certs');
const ca = new X509Certificate(await readFile(join(certDir, 'android-dev-ca.pem')));
const serverCert = new X509Certificate(await readFile(join(certDir, 'cert.pem')));
const now = new Date();

if (!ca.ca || !ca.checkIssued(ca) || !ca.verify(ca.publicKey) ||
    ca.validFromDate > now || ca.validToDate <= now) {
  throw new Error('server/certs/android-dev-ca.pem must contain a valid self-signed CA certificate.');
}
if (serverCert.ca || !serverCert.checkIP(apiUrl.hostname) || !serverCert.checkIssued(ca) ||
    !serverCert.verify(ca.publicKey) || serverCert.validFromDate > now || serverCert.validToDate <= now) {
  throw new Error(`server/certs/cert.pem must cover ${apiUrl.hostname} and be signed by android-dev-ca.pem.`);
}

const stagingDir = await mkdtemp(join(tmpdir(), 'healthlink-demo-ca-'));
const publicCaFile = join(stagingDir, 'healthlink-demo-ca.cer');
try {
  // Export only the public certificate, even if the input PEM has other blocks.
  await writeFile(publicCaFile, ca.raw);
  process.env.HEALTHLINK_DEMO_CA_FILE = publicCaFile;
  process.env.HEALTHLINK_DEMO_CA_THUMBPRINT = ca.fingerprint.replaceAll(':', '');

  await build({
    projectDir,
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    config: {
      directories: { output: 'release/tailscale-demo' },
      nsis: {
        include: 'installer/trust-demo-ca.nsh',
        artifactName: 'LeoVitalHealthLink-TailscaleDemo-Setup-${version}.${ext}',
      },
    },
  });
} finally {
  await rm(publicCaFile, { force: true });
  await rmdir(stagingDir);
}
