// Runs in its own thread (see files.mjs): reads one file and says what is to be stored of it.
import {setPriority} from 'node:os';
import {parentPort, workerData} from 'node:worker_threads';
import {prepareFile} from './files.mjs';

// On Linux this is the priority of this thread only, elsewhere it would be that of the whole server.
if (process.platform === 'linux') try { setPriority(10); } catch { /* answers just share the processor equally */ }
const {name, bytes, pages} = workerData;
parentPort.postMessage(prepareFile(name, bytes && Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), pages));
