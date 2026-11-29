import * as core from '@actions/core';
import { readFileSync } from 'fs';
import { printLogTail } from './log';

/** How long the CLI gets to delete the tunnel and exit after SIGTERM. */
const EXIT_WAIT_MS = 10_000;
const POLL_MS = 200;

/**
 * Whether the process is still running. A zombie counts as exited: in a container whose PID 1
 * doesn't reap orphans, the CLI lingers as one after it exits, and signal 0 still reaches it.
 */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) !== 'Z';
  } catch {
    return true;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run(): Promise<void> {
  const pidStr = core.getState('tunnel-pid');
  const logPath = core.getState('tunnel-log') || undefined;
  if (!pidStr) {
    return;
  }
  const pid = parseInt(pidStr, 10);
  if (!Number.isInteger(pid) || pid <= 0) {
    return;
  }

  try {
    process.kill(pid, 'SIGTERM');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ESRCH') {
      // The CLI stopped before the job ended, so the tunnel was down for part of it.
      core.warning('The hookbase tunnel had already exited before cleanup. Its log is below.');
    } else {
      core.warning(
        `Failed to stop the hookbase tunnel (pid=${pid}): ${err instanceof Error ? err.message : String(err)}`
      );
    }
    printLogTail(logPath, 'hookbase tunnel log (last lines)');
    return;
  }

  // The CLI deletes the tunnel on SIGTERM, then exits. The runner can end the job as soon as this
  // step returns, so wait for that, or the tunnel is left behind.
  core.info(`Sent SIGTERM to the hookbase tunnel (pid=${pid}); waiting for it to delete the tunnel...`);
  const deadline = Date.now() + EXIT_WAIT_MS;
  while (isRunning(pid) && Date.now() < deadline) {
    await sleep(POLL_MS);
  }

  if (!isRunning(pid)) {
    core.info('Tunnel closed.');
    return;
  }

  core.warning(
    `The hookbase tunnel did not exit within ${EXIT_WAIT_MS / 1000}s, so the tunnel may not have been deleted. ` +
      'Stopping it. Its log is below.'
  );
  printLogTail(logPath, 'hookbase tunnel log (last lines)');
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // Exited in the meantime.
  }
}

run().catch((err) => {
  core.warning(`Tunnel cleanup failed: ${err instanceof Error ? err.message : String(err)}`);
});
