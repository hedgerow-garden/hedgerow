export { domainError, LAYOUT_ERRORS } from './lib/domain-error';
export { rotateBed90, localToPlan, bedPlanSize } from './lib/rotate';
export { planToLocal } from './lib/plan-coords';
export { plantingFootprintRadius } from './lib/footprint';
export { hitTestPlan, classifyGesture, isClickNotDrag } from './lib/hit-test';
export { applyPlantingDrop, plantingDropOutcome } from './lib/drop';
export { plantingMarkLabel } from './lib/planting-labels';
export { drawableBeds } from './lib/drawable-beds';
export {
  hasLayoutChanges,
  layoutChanges,
  layoutPutBody,
  restoreLayout,
  type LayoutChanges,
} from './lib/layout-changes';
export { overviewPlantingLabels } from './lib/overview-labels';
export { bedSeedNeeds, seedsToSow, type SeedNeed } from './lib/seed-needs';
export { originFromCenter, originFromGrabOffset } from './lib/origin';
export { catalogDropOutcome } from './lib/catalog-drop';
export { assertCompleteGeometry, isOrientation } from './lib/geometry';
export {
  pairRequiredSpacing,
  fitClearance,
  fitsInBed,
  placementFits,
  centerDistance,
  remainingGridCount,
} from './lib/spacing';
export {
  HALF_FOOT_INCHES,
  snapHalfFoot,
  frameAround,
  rectsFit,
  clampSizeToPlot,
  clampOriginToPlot,
  rectAtPlotEdge,
  formatPlanFrame,
  fitView,
  planOutlineFrame,
  visibleArea,
  zoomAbout,
  MIN_PLAN_SCALE,
  MAX_PLAN_SCALE,
  type PlanView,
} from './lib/plan-frame';
export type { PlanFrame, PlanRect } from './lib/plan-frame';
export { evaluateLayout } from './lib/evaluate-layout';
export { placementNotes, spacingInchesFor, sunDisagrees } from './lib/placement-notes';
export { areaSoilTestFor, phAdvice, soilTestNotes, testForBed } from './lib/soil-advice';
export { fitWalkwayToPlot, fitBedToPlot, withoutBed, withSoilTest } from './lib/layout-edits';
export {
  directSeedPlanting,
  plannedForBed,
  treePlanting,
  waitingTransplants,
} from './lib/bed-plantings';
export {
  rootstockOptions,
  plantTreeInBed,
  rootstockGrowthFacts,
  rootstockGrowthNote,
  rootstockHardinessNote,
  rootstockSupportNote,
  sizeTreeBed,
  treeSpacingInches,
  type RootstockOptionGroup,
} from './lib/tree-bed';
