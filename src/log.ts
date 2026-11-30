import * as core from '@actions/core';
import { existsSync, readFileSync } from 'fs';

const TAIL_LINES = 40;

/**
 * Prints the end of the hookbase CLI's log in a collapsed group. Query strings are cut first: the
 * log lists the requests the tunnel forwarded, a webhook URL's query can carry a token, and a
 * public repository's job logs are public.
 */
export function printLogTail(logPath: string | undefined, title: string): void {
  if (!logPath || !existsSync(logPath)) return;
  let contents: string;
  try {
    contents = readFileSync(logPath, 'utf8');
  } catch {
    return;
  }
  const tail = contents
    .trimEnd()
    .split('\n')
    .slice(-TAIL_LINES)
    .join('\n')
    .replace(/\?[^\s"']+/g, '?…');
  if (!tail) return;
  core.startGroup(title);
  core.info(tail);
  core.endGroup();
}
