import { describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { PipelineRunDetailDto, PipelineRunSummaryDto } from '@hedgerow/shared-types';
import { settled } from '@hedgerow/web-shared-ui/testing';
import { PipelinePage } from './pipeline.page';

const RUNS = '/api/admin/pipeline/runs';

function run(overrides: Partial<PipelineRunSummaryDto> = {}): PipelineRunSummaryDto {
  return {
    id: 'r1',
    status: 'running',
    triggeredBy: 'operator',
    startedAt: '2026-12-19T08:00:00Z',
    finishedAt: null,
    plantsUpserted: 0,
    plantsDeprecated: 0,
    plantsReactivated: 0,
    recordsRejected: 0,
    errorMessage: null,
    ...overrides,
  };
}

function list(items: PipelineRunSummaryDto[]) {
  return { items, page: 1, pageSize: 20, totalCount: items.length };
}

async function render() {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const fixture = TestBed.createComponent(PipelinePage);
  const backend = TestBed.inject(HttpTestingController);
  fixture.detectChanges();
  return { fixture, backend, text: () => fixture.nativeElement.textContent as string };
}

function click(fixture: Awaited<ReturnType<typeof render>>['fixture'], label: string) {
  const buttons = [...fixture.nativeElement.querySelectorAll('button')] as HTMLButtonElement[];
  buttons.find((b) => b.textContent?.trim() === label)?.click();
}

describe('PipelinePage', () => {
  it('says so when there are no runs yet', async () => {
    const { fixture, backend, text } = await render();
    backend.expectOne(`${RUNS}?page=1&pageSize=20`).flush(list([]));
    await settled(fixture);
    expect(text()).toContain('No runs yet.');
  });

  it('starts a run, follows it until it finishes, and lists it', async () => {
    const { fixture, backend, text } = await render();
    backend.expectOne(`${RUNS}?page=1&pageSize=20`).flush(list([]));
    await settled(fixture);

    click(fixture, 'Start run');
    const start = backend.expectOne({ method: 'POST', url: RUNS });
    start.flush({ ...run(), sources: [] });
    await settled(fixture);

    const done: PipelineRunDetailDto = {
      ...run({ status: 'succeeded', plantsUpserted: 12 }),
      sources: [
        {
          sourceId: 'hedgerow-data',
          status: 'succeeded',
          recordsAccepted: 12,
          recordsRejected: 0,
          errorMessage: null,
        },
      ],
      merges: [],
    };
    backend.expectOne(`${RUNS}/r1`).flush(done);
    await settled(fixture);
    for (const request of backend.match(`${RUNS}?page=1&pageSize=20`)) {
      request.flush(list([run({ status: 'succeeded', plantsUpserted: 12 })]));
    }
    await settled(fixture);

    expect(text()).toContain('Status: succeeded');
    expect(text()).toContain('hedgerow-data: succeeded (accepted 12');
    expect(text()).toContain('upserted 12');
    expect(text()).not.toContain('No runs yet.');
    backend.verify();
  });

  it('says so when a run cannot be started', async () => {
    const { fixture, backend, text } = await render();
    backend.expectOne(`${RUNS}?page=1&pageSize=20`).flush(list([]));
    await settled(fixture);

    click(fixture, 'Start run');
    backend
      .expectOne({ method: 'POST', url: RUNS })
      .flush('busy', { status: 409, statusText: 'Conflict' });
    await settled(fixture);

    expect(text()).toContain('Could not start pipeline run');
  });
});
