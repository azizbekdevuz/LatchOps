import { createServer } from 'node:net';
import { spawn } from 'node:child_process';

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

const webPort = await reservePort();
const pgPort = await reservePort();
const child = spawn('pnpm', ['exec', 'playwright', 'test'], {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    AUTH_E2E_WEB_PORT: String(webPort),
    AUTH_E2E_PG_PORT: String(pgPort),
  },
});

child.on('exit', (code) => process.exit(code ?? 1));
