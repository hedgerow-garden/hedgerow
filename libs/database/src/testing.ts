// Test-only entry point: repository tests in every persistence library build
// their database and fixtures with this. Production code never imports it.
export * from './lib/test-db';
