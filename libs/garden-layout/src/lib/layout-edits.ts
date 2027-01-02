import type {
  BedGeometryDto,
  GardenLayoutDto,
  LayoutWalkwayDto,
  SoilTestDto,
  SoilTestOwner,
} from '@hedgerow/shared-types';
import { clampOriginToPlot, clampSizeToPlot, type PlanFrame } from './plan-frame';
import { bedPlanSize } from './rotate';

/**
 * A bed's shape moved inside the garden, on the half-foot grid.
 *
 * @param plot - The garden's length and width; `null` when the gardener has not
 *   set them, and then the bed is returned as it is.
 * @param snapSize - True when the size changed, so it snaps and shrinks to fit;
 *   false keeps length and width and only moves the origin.
 */
export function fitBedToPlot(
  geo: BedGeometryDto,
  plot: PlanFrame | null,
  snapSize: boolean,
): BedGeometryDto {
  if (!plot) return geo;
  const plan = bedPlanSize(geo);
  const size = snapSize
    ? clampSizeToPlot(plot, {
        x: geo.originXInches,
        y: geo.originYInches,
        width: plan.width,
        height: plan.height,
      })
    : plan;
  const origin = clampOriginToPlot(plot, {
    x: geo.originXInches,
    y: geo.originYInches,
    width: size.width,
    height: size.height,
  });
  const rotated = geo.orientation === 90 || geo.orientation === 270;
  return {
    ...geo,
    ...origin,
    lengthInches: rotated ? size.height : size.width,
    widthInches: rotated ? size.width : size.height,
  };
}

/**
 * A walkway moved inside the garden, on the half-foot grid.
 *
 * @param plot - As for {@link fitBedToPlot}.
 * @param snapSize - As for {@link fitBedToPlot}.
 */
export function fitWalkwayToPlot(
  walkway: LayoutWalkwayDto,
  plot: PlanFrame | null,
  snapSize: boolean,
): LayoutWalkwayDto {
  if (!plot) return walkway;
  const size = snapSize
    ? clampSizeToPlot(plot, {
        x: walkway.originXInches,
        y: walkway.originYInches,
        width: walkway.lengthInches,
        height: walkway.widthInches,
      })
    : { width: walkway.lengthInches, height: walkway.widthInches };
  const origin = clampOriginToPlot(plot, {
    x: walkway.originXInches,
    y: walkway.originYInches,
    width: size.width,
    height: size.height,
  });
  return { ...walkway, ...origin, lengthInches: size.width, widthInches: size.height };
}

/**
 * A layout without a bed, as deleting it leaves things: plants sown in it go
 * with it, and transplants in it go back to waiting.
 */
export function withoutBed(layout: GardenLayoutDto, bedId: string): GardenLayoutDto {
  const inBed = (p: GardenLayoutDto['plantings'][number]) =>
    p.bedId === bedId || p.placement?.bedId === bedId;
  return {
    ...layout,
    beds: layout.beds.filter((b) => b.id !== bedId),
    plantings: layout.plantings
      .filter((p) => !(p.startMethod === 'direct_seed' && inBed(p)))
      .map((p) => (inBed(p) ? { ...p, bedId: null, placement: null } : p)),
  };
}

/**
 * A layout with a bed's or an area's latest soil test replaced.
 *
 * @param next - Given the current latest test (`null` for none), returns the
 *   new latest, or `null` when none is left.
 */
export function withSoilTest(
  layout: GardenLayoutDto,
  owner: SoilTestOwner,
  next: (current: SoilTestDto | null) => SoilTestDto | null,
): GardenLayoutDto {
  if ('bedId' in owner) {
    return {
      ...layout,
      beds: layout.beds.map((b) =>
        b.id === owner.bedId ? { ...b, soilTest: next(b.soilTest ?? null) } : b,
      ),
    };
  }
  const tests = layout.areaSoilTests ?? [];
  const others = tests.filter((t) => t.areaId !== owner.areaId);
  const test = next(tests.find((t) => t.areaId === owner.areaId) ?? null);
  return { ...layout, areaSoilTests: test ? [...others, test] : others };
}
