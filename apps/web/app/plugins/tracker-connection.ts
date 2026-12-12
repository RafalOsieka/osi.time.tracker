import { createDirectAdapter } from '~/utils/remote/create-direct-adapter';
import { ExtensionExecutionAdapter } from '~/utils/remote/extension-execution-adapter';
import { createTrackerConnection } from '~/utils/remote/tracker-connection';

// Provides the Tracker connection over this browser's API keys, Direct browser access and the
// Browser extension. Tests replace its routes with a fake Tracker (`installFakeTracker`).
export default defineNuxtPlugin(() => {
  const { get: apiKey } = useTrackerSecret();
  return {
    provide: {
      trackerConnection: createTrackerConnection({
        apiKey,
        direct: createDirectAdapter,
        extension: (tracker, key) => new ExtensionExecutionAdapter(tracker, key),
      }),
    },
  };
});
