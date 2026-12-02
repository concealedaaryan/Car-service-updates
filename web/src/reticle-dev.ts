// Dev-only. Loaded for you after connect() — by @reticlehq/vite-plugin's injected connect, or by
// the connect file init wrote for a framework that connects itself — so you do not import it.
// Self-guards on import.meta.env.DEV, so it is a no-op in a production build.
import { registerCapabilities } from '@reticlehq/react';

if (import.meta.env.DEV) {
  // ── Start with ONE flow. ─────────────────────────────────────────────────────────────────────
  // You do not need to describe the whole app to get value, and trying to is the slow path. Register
  // the store your most important flow reads, and list the testids that flow touches. Add more later,
  // when a flow you actually replay needs them.
  //
  // Registering a store is the highest-value line in this file: it lets the agent check what the app
  // BELIEVES, not just what it rendered — the class of bug a screenshot cannot see. Pass the STORE,
  // not `() => store.getState()`: the store form wires `subscribe` too, so every mutation emits a
  // state diff; the getter form is read-only and silently produces empty diffs.
  // No state library detected. If you add one, register it here — see https://docs.reticle.sh/state-management

  registerCapabilities({
    testids: [
      // home
      'new-job-link',
      // the worker flow (NewJob)
      'customer-search',
      'customer-option',
      'selected-customer',
      'photo-input',
      'photo-picker',
      'photo-preview',
      'service-select',
      'submit-update',
      'update-done',
      'done-title',
      // customer form
      'customer-car-number',
      'customer-bay',
      'customer-phone',
      'customer-save',
      // the job's car card — edit the car, or add another plate to its flat
      'add-car-number-plate',
      // the wash counts — the whole book, or one car
      'counts-view-book',
      'counts-view-car',
    ],
    signals: [], // names you pass to reticle.signal()
    stores: [], // no state library in this app (React state + the REST API)
  });
}

// Supply the dev flag type when the host does not include vite/client.
// These interfaces merge with vite/client when it is already present.
declare global {
  interface ImportMetaEnv {
    DEV: boolean;
  }
  interface ImportMeta {
    readonly env: ImportMetaEnv;
  }
}
