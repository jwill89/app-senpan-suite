/** A festival map as staff read it, for the specs, with fields overridden per test. */
import type { FestivalMap } from '@/api/client'

export function festivalMap(over: Partial<FestivalMap> = {}): FestivalMap {
  return {
    id: 7,
    title: 'Obon Matsuri 2026',
    slug: 'obon-2026',
    publicPath: 'obon-2026',
    description: 'Come along.',
    times: [{ label: 'Day 1', start: '2026-08-01T18:00:00Z', end: '2026-08-01T22:00:00Z' }],
    mapImage: 'images/festival_maps/plan.png',
    status: 'published',
    createdAt: '2026-07-01T00:00:00Z',
    stallCount: 1,
    stalls: [
      {
        id: 11,
        shape: 'rect',
        color: '#e0a480',
        selectionColor: '',
        textColor: '',
        placement: { x: 10, y: 20, width: 15, height: 10, rotation: 0 },
        sortOrder: 0,
        occupants: [
          {
            id: 21,
            affiliateId: 3,
            affiliateName: 'Flora Teahouse',
            title: 'Flora Teahouse',
            description: 'Tea and cakes.',
            eventCarrd: '',
            stallType: 'food',
            typeLabel: '',
            times: [{ label: 'Day 1', start: '2026-08-01T19:00:00Z', end: null }],
            sortOrder: 0,
            hideAffiliate: false,
          },
        ],
      },
    ],
    ...over,
  }
}
