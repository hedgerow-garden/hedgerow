import { gardenAccess } from '@hedgerow/shared-types';
import type { SoilTestCreateDto, SoilTestDto, SoilTestOwner } from '@hedgerow/shared-types';
import type { MembershipReader } from '@hedgerow/auth';
import { domainError, PLANTING_ERRORS } from './domain-error';
import type { AreaInGarden, BedReader, SoilTestStore } from './ports';

/** What {@link SoilTestService} reads and writes through, by name. */
export interface SoilTestServiceDeps {
  memberships: MembershipReader;
  areas: AreaInGarden;
  beds: Pick<BedReader, 'getInGarden'>;
  tests: SoilTestStore;
}

/**
 * Recording soil tests of an area or a bed. Members who can change beds can
 * record them. A greenhouse grows in trays, so it takes no test.
 *
 * @see ADR 0033
 */
export class SoilTestService {
  constructor(
    private readonly deps: SoilTestServiceDeps,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async record(
    userId: string,
    gardenId: string,
    owner: SoilTestOwner,
    input: SoilTestCreateDto,
  ): Promise<SoilTestDto> {
    await this.requireOwner(userId, gardenId, owner);
    // A day of slack, so a test dated in a time zone ahead of UTC is not refused.
    const tomorrow = new Date(this.now().getTime() + 86_400_000).toISOString().slice(0, 10);
    if (input.testedOn > tomorrow) {
      throw domainError('VALIDATION_ERROR', 'The test date cannot be in the future');
    }
    return this.deps.tests.insert(owner, input);
  }

  /** Deletes a test entered by mistake, and returns its owner's latest test now. */
  async remove(
    userId: string,
    gardenId: string,
    owner: SoilTestOwner,
    testId: string,
  ): Promise<{ latest: SoilTestDto | null }> {
    await this.requireOwner(userId, gardenId, owner);
    if (!(await this.deps.tests.delete(owner, testId))) {
      throw domainError('NOT_FOUND', 'Soil test not found');
    }
    return { latest: await this.deps.tests.latestFor(owner) };
  }

  private async requireOwner(userId: string, gardenId: string, owner: SoilTestOwner) {
    gardenAccess(
      await this.deps.memberships.get(gardenId, userId),
      'edit',
      PLANTING_ERRORS.viewerBeds,
    );
    if ('bedId' in owner) {
      if (!(await this.deps.beds.getInGarden(gardenId, owner.bedId))) {
        throw PLANTING_ERRORS.bedNotFound();
      }
      return;
    }
    const area = await this.deps.areas.getInGarden(gardenId, owner.areaId);
    if (!area) throw domainError('NOT_FOUND', 'Area not found');
    if (area.kind === 'greenhouse') {
      throw domainError('VALIDATION_ERROR', 'A greenhouse grows in trays; test a bed instead');
    }
  }
}
