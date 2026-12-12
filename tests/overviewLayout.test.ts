/**
 * Unit tests for Overview dashboard helpers, multi-member Screening card rendering,
 * factual insight line, budget/trend helpers, skeleton loading, and empty states.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import type { BudgetSummaryResponse } from '../src/services/api.ts';
import {
  buildOverviewInsightLine,
  computeSpendTrend,
  formatOverviewScreeningLine,
  getBudgetStatusMeta,
} from '../src/components/overview/helpers.ts';

function makeBudget(over: Partial<BudgetSummaryResponse>): BudgetSummaryResponse {
  return {
    month: '2026-12',
    currency: 'INR',
    budgetLimit: 1000,
    totalSpent: 50,
    remainingBudget: 950,
    purchaseCount: 1,
    categoryBreakdown: [],
    budgets: [],
    monthlyTrend: [],
    ...over,
  };
}

test('formatOverviewScreeningLine handles 0, 1, partial multiple, and all members', () => {
  assert.equal(formatOverviewScreeningLine([], 3), 'No member selected');
  assert.equal(formatOverviewScreeningLine([{ name: 'manu' }], 3), 'Screening: manu');
  assert.equal(
    formatOverviewScreeningLine([{ name: 'manu' }, { name: 'anu' }, { name: 'ravi' }], 4),
    'Screening: manu +2'
  );
  assert.equal(
    formatOverviewScreeningLine([{ name: 'manu' }, { name: 'anu' }, { name: 'ravi' }], 3),
    'Screening: all 3 members'
  );
});

test('buildOverviewInsightLine, getBudgetStatusMeta, and computeSpendTrend derive factual summaries without AI', () => {
  assert.equal(
    buildOverviewInsightLine({ budgetSummary: null, purchases: [], latestReport: null }),
    null
  );

  assert.equal(
    buildOverviewInsightLine({
      budgetSummary: makeBudget({ totalSpent: 50, budgetLimit: 1000, remainingBudget: 950 }),
      purchases: [],
      latestReport: null,
    }),
    '5% of your monthly budget used.'
  );

  assert.equal(
    getBudgetStatusMeta(makeBudget({ totalSpent: 850, budgetLimit: 1000, remainingBudget: 150 })).label,
    'Near limit'
  );

  assert.equal(
    getBudgetStatusMeta(makeBudget({ totalSpent: 1200, budgetLimit: 1000, remainingBudget: -200 })).status,
    'over'
  );

  assert.equal(
    computeSpendTrend(makeBudget({ monthlyTrend: [{ month: '2026-12', spent: 100, budgetLimit: 1000 }] })),
    null
  );

  const upTrend = computeSpendTrend(
    makeBudget({
      monthlyTrend: [
        { month: '2026-11', spent: 100, budgetLimit: 1000 },
        { month: '2026-12', spent: 150, budgetLimit: 1000 },
      ],
    })
  );
  assert.equal(upTrend?.direction, 'up');
  assert.equal(upTrend?.label, '+50% vs last mo');
});

test('OverviewSection renders all selected members in Screening card, slim empty states, and skeletons', () => {
  const script = `
    import assert from 'node:assert/strict';
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { OverviewSection } from './src/components/OverviewSection.tsx';

    const members = [
      { id: 'm1', familyId: 'f1', userId: 'u1', name: 'Manu', age: 30, allergies: ['Peanut'], dietaryRestrictions: [], foodsToAvoid: [], nutritionalPreferences: [], conditions: [], autoAdded: {}, notes: '', createdAt: '', updatedAt: '' },
      { id: 'm2', familyId: 'f1', userId: 'u1', name: 'Anu', age: 28, allergies: [], dietaryRestrictions: ['Vegan'], foodsToAvoid: [], nutritionalPreferences: [], conditions: [], autoAdded: {}, notes: '', createdAt: '', updatedAt: '' },
      { id: 'm3', familyId: 'f1', userId: 'u1', name: 'Ravi', age: 8, allergies: [], dietaryRestrictions: [], foodsToAvoid: [], nutritionalPreferences: [], conditions: [], autoAdded: {}, notes: '', createdAt: '', updatedAt: '' },
    ];

    // 1. Multi-member Screening card + slim empty states (< 2 months trend, no report, no purchases)
    const html = renderToStaticMarkup(
      React.createElement(OverviewSection, {
        familyName: 'Home',
        members,
        selectedMember: members[0],
        selectedMembers: members,
        purchases: [],
        budgetSummary: {
          month: '2026-12',
          budgetLimit: 1000,
          totalSpent: 50,
          remainingBudget: 950,
          purchaseCount: 0,
          monthlyTrend: [{ month: '2026-12', spent: 50, budgetLimit: 1000 }],
        },
        latestReport: null,
        currency: 'INR',
        onNavigate: () => {},
      })
    );
    assert.ok(html.includes('Manu'));
    assert.ok(html.includes('Anu'));
    assert.ok(html.includes('Ravi'));
    assert.ok(html.includes('Screening: all 3 members'));
    assert.ok(html.includes('5% of your monthly budget used.'));
    assert.ok(html.includes('Analyze a product'));
    assert.ok(html.includes('Record at least 2 months'));
    assert.ok(html.includes('No recent purchases yet'));

    // 2. Loading skeleton state
    const loadingHtml = renderToStaticMarkup(
      React.createElement(OverviewSection, {
        familyName: 'Home',
        members: [],
        selectedMember: null,
        selectedMembers: [],
        purchases: [],
        budgetSummary: null,
        latestReport: null,
        currency: 'INR',
        loading: true,
        onNavigate: () => {},
      })
    );
    assert.ok(loadingHtml.includes('Loading overview'));
  `;
  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });
});
