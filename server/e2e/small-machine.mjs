// Holds the app, with the programs it starts, on a part of a processor core, to see how it does on a small or shared server:
//   SMALL_MACHINE=0.25,1000 node server/e2e/everyday.mjs <folder>     a quarter of a core and 1,000 MB of memory
// It only imitates one: a real server also has another processor, a slower disk and neighbours. Needs Linux with cgroup v1 and root.
import {mkdirSync, writeFileSync} from 'node:fs';

const [cores, megabytes] = (process.env.SMALL_MACHINE ?? '').split(',').map(Number), PERIOD = 20_000; // microseconds

/** What to hand to spawn() to start node with these arguments, held back if SMALL_MACHINE says so. */
export function node(...args) {
  const command = ['--no-warnings', ...args];
  if (!cores) return [process.execPath, command];
  const groups = [group('cpu', {'cpu.cfs_period_us': PERIOD, 'cpu.cfs_quota_us': Math.round(cores * PERIOD)}),
    ...megabytes ? [group('memory', {'memory.limit_in_bytes': megabytes * 1e6})] : []];
  // The shell puts itself in and becomes the app, so that what the app starts is in too.
  return ['sh', ['-c', `${groups.map(g => `echo $$ > ${g}/cgroup.procs`).join(' && ')} && exec "$0" "$@"`, process.execPath, ...command]];
}

function group(kind, values) {
  const folder = `/sys/fs/cgroup/${kind}/small-machine`;
  mkdirSync(folder, {recursive: true});
  for (const [name, value] of Object.entries(values)) writeFileSync(`${folder}/${name}`, String(value));
  return folder;
}
