const { spawn } = require('child_process');

const cwd = 'd:/2026hackson/chord';
const server = spawn('pnpm', ['dev'], { cwd, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
let ready = false;
let stdout = '';
let stderr = '';

server.stdout.on('data', (d) => {
  const s = d.toString();
  stdout += s;
  if (s.includes('Ready in') || s.includes('Local:') || s.includes('localhost:3000')) {
    ready = true;
  }
});
server.stderr.on('data', (d) => {
  stderr += d.toString();
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

(async () => {
  try {
    for (let i = 0; i < 90 && !ready; i += 1) {
      await sleep(1000);
    }
    if (!ready) {
      throw new Error('dev server not ready\nSTDOUT:\n' + stdout.slice(-4000) + '\nSTDERR:\n' + stderr.slice(-4000));
    }

    const response = await fetch('http://127.0.0.1:3000/api/xiaobai-create/final-lyrics-cover', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceFileName: 'dj.mp3' }),
    });
    const text = await response.text();
    console.log('HTTP', response.status);
    console.log(text);
  } catch (error) {
    console.error(String((error && error.stack) || error));
    process.exitCode = 1;
  } finally {
    server.kill();
  }
})();
