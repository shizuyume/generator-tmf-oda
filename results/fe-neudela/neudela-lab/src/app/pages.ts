// The pages of this app as the Overview uses them: where each one is, what its records are called and
// where to read them.
import { hubService, partyRevSharingAlgorithmService } from './services';
import type { PageInfo } from '../pages/overview/records';

export const PAGES: Record<string, PageInfo> = {
  partyRevSharingAlgorithm: {
    path: '/party-rev-sharing-algorithm',
    label: 'Revenue Sharing Algorithms',
    noun: ['algorithm', 'algorithms'],
    service: partyRevSharingAlgorithmService,
    title: 'name',
    changed: 'lastUpdate',
    create: 'New Algorithm',
    labels: { id: 'ID', name: 'Name', description: 'Description', href: 'API href' },
    options: {},
  },
  hub: {
    path: '/hub',
    label: 'Event Hub',
    noun: ['subscription', 'subscriptions'],
    service: hubService,
    title: 'callback',
    create: 'New Subscription',
    labels: { id: 'ID', callback: 'Callback URL', query: 'Query Filter', href: 'API href' },
    options: {},
  },
};
