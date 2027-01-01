// One schema, one file per area (ADR 0057). Foreign keys cross areas, so the
// files import each other's tables; the migrations stay one history.
export * from './accounts';
export * from './catalog';
export * from './gardens';
export * from './plantings';
export * from './care';
export * from './journal';
export * from './seeds';
export * from './varieties';
