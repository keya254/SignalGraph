import Resolver from '@forge/resolver';
import { runAllProbes } from '../lib/probes';
import { getDashboard } from '../lib/repo';
import { simulate } from '../lib/simulator';

const resolver = new Resolver();

resolver.define('getText', () => 'SignalGraph');
resolver.define('runDiagnostics', async () => runAllProbes());
resolver.define('getDashboard', async () => getDashboard());
resolver.define('simulateEvent', async (req) => simulate((req && req.payload && req.payload.scenario) || 'outage'));

export const handler = resolver.getDefinitions();
