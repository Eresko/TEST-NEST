import { describe, expect, it } from '@jest/globals';
import {
    computeAccountSummary,
    computeMonthlyStats,
} from '../../src/wallet/wallet-calculator.js';

describe('wallet-calculator', () => {
  it('computes balance and available excluding closed holds', () => {
    const summary = computeAccountSummary({
      id: 101,
      currency: 'USD',
      incoming: [
        {
          id: 1,
          accountFromId: null,
          accountToId: 101,
          amount: 0.1,
          status: 'COMPLETED',
          parentId: null,
          createdAt: new Date('2026-01-02T10:00:00Z'),
        },
        {
          id: 2,
          accountFromId: null,
          accountToId: 101,
          amount: 0.2,
          status: 'COMPLETED',
          parentId: null,
          createdAt: new Date('2026-01-02T10:05:00Z'),
        },
      ],
      outgoing: [
        {
          id: 3,
          accountFromId: 101,
          accountToId: 801,
          amount: 0.05,
          status: 'HELD',
          parentId: null,
          createdAt: new Date('2026-01-03T10:00:00Z'),
          children: [{ status: 'COMPLETED' }],
        },
        {
          id: 4,
          accountFromId: 101,
          accountToId: 801,
          amount: 0.1,
          status: 'HELD',
          parentId: null,
          createdAt: new Date('2026-01-04T10:00:00Z'),
          children: [],
        },
      ],
    });

    expect(summary.balance).toBe(0.3);
    expect(summary.available).toBe(0.2);
  });

  it('cuts months in UTC and ignores own-account transfers', () => {
    const stats = computeMonthlyStats([
      {
        id: 101,
        currency: 'USD',
        incoming: [
          {
            id: 10,
            accountFromId: null,
            accountToId: 101,
            amount: 100,
            status: 'COMPLETED',
            parentId: null,
            createdAt: new Date('2026-01-31T23:30:00-05:00'),
          },
        ],
        outgoing: [
          {
            id: 11,
            accountFromId: 101,
            accountToId: 102,
            amount: 50,
            status: 'COMPLETED',
            parentId: null,
            createdAt: new Date('2026-02-05T10:00:00Z'),
            children: [],
          },
        ],
      },
      {
        id: 102,
        currency: 'USD',
        incoming: [
          {
            id: 11,
            accountFromId: 101,
            accountToId: 102,
            amount: 50,
            status: 'COMPLETED',
            parentId: null,
            createdAt: new Date('2026-02-05T10:00:00Z'),
          },
        ],
        outgoing: [],
      },
    ]);

    expect(stats).toEqual([
      {
        month: '2026-02',
        currency: 'USD',
        income: 100,
        expense: 0,
        count: 1,
      },
    ]);
  });
});
