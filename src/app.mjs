// Boot sequence shared by every command that talks to the network.
//   1. install the egress guard (learn mode)
//   2. bring the Nym tunnel up (the guard records the Nym client's own hosts)
//   3. arm the guard: from now on the application cannot open any connection itself
//   4. make the mixnet the process-wide default transport for ethers
import { FetchRequest } from 'ethers';
import { EgressGuard } from './guard.mjs';
import { FlowRecorder } from './flows.mjs';
import { Mixnet, mixGetUrl } from './tunnel.mjs';
import { NYM_INFRA_SUFFIXES } from './config.mjs';

export async function boot({ log = console.log, recorder = new FlowRecorder(), guard } = {}) {
  guard = guard || new EgressGuard({ infraSuffixes: NYM_INFRA_SUFFIXES, block: process.env.NYM_GUARD_AUDIT !== '1' });
  guard.install();
  guard.setMode('learn');
  const mix = new Mixnet(recorder);
  await mix.start({ log });
  guard.setMode('armed');
  FetchRequest.registerGetUrl(mixGetUrl); // even code that forgets to set a transport is routed via mixnet
  log(`Egress guard armed. Nym infrastructure hosts observed: ${guard.infraList().length}`);
  return { mix, guard, recorder };
}
