// Runs in its own thread (see files.mjs): reads one file and says what is to be stored of it.
import {parentPort, workerData} from 'node:worker_threads';
import {prepareFile} from './files.mjs';

const {name, bytes, pages} = workerData;
parentPort.postMessage(prepareFile(name, bytes && Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), pages));
