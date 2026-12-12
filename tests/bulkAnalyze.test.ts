/**
 * Unit tests for Quick Text bulk analysis & purchase logging (`Analyze all` and
 * `Analyze + log purchases`): empty/single/multi-member modes, partial failures,
 * Malayalam-origin `englishName` + units, null-member purchase logging, and results UI rendering.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import type { AgentAnalysisReport, QuickParseItem } from '../server/types.ts';
import {
  buildAnalyzePayloadForReviewItem,
  buildPurchasePayloadForReviewItem,
  runBulkAnalyzeAndLog,
} from '../src/components/manual-entry/bulkAnalyzeHelpers.ts';

function makeQuickItem(over: Partial<QuickParseItem> & { id: string }): QuickParseItem {
  return {
    id: over.id,
    rawText: over.rawText ?? '2 kg basmati rice',
    parsed: over.parsed ?? {
      name: 'basmati rice',
      englishName: 'basmati rice',
      quantityValue: '2',
      unit: 'kg',
      category: 'Grains & Pulses',
      isPackagedLikely: false,
      confidence: 0.9,
    },
    match: over.match ?? {
      source: 'ifct_2017',
      product: {
        id: 'ifct-rice',
        barcode: null,
        name: 'Rice, raw, milled',
        brand: 'IFCT 2017',
        category: 'Grains & Pulses',
        categoriesTags: [],
        ingredientsText: 'Rice',
        allergensTags: [],
        additivesTags: [],
        nutriScore: null,
        imageUrl: null,
        quantity: '100 g',
        nutriments: {
          energyKcal: 356,
          carbohydrates: 78,
          sugars: 0.2,
          protein: 7.9,
          fat: 0.5,
          saturatedFat: 0.1,
          sodium: 0.005,
          salt: 0.01,
          fiber: 2.8,
        },
        source: 'ifct_2017',
        missingFields: [],
        offUrl: null,
      },
      confidence: 0.92,
    },
    alternatives: over.alternatives ?? [],
    needsReview: over.needsReview ?? false,
  };
}

function makeFakeReport(name: string): AgentAnalysisReport {
  return {
    taskType: 'manual_analysis',
    orchestrationMode: 'deterministic_fallback',
    modelUsed: null,
    productFound: true,
    product: null,
    ingredientAnalysis: null,
    nutritionalAnalysis: null,
    familyCompatibility: null,
    alternatives: null,
    missingInformationWarnings: [],
    needsManualCorrection: false,
    needsOcrOrManualFallback: false,
    agentSummary: `Analyzed ${name}.`,
    plan: [],
    reflections: [],
    executionLogs: [],
    timestamp: new Date().toISOString(),
  };
}

test('buildAnalyzePayloadForReviewItem uses englishName, matched product, and ml/pcs/kg units', () => {
  const malayalamItem = makeQuickItem({
    id: 'ml-1',
    rawText: 'അര ലിറ്റർ പാൽ',
    parsed: {
      name: 'പാൽ',
      englishName: 'milk',
      quantityValue: '500',
      unit: 'ml',
      category: 'Dairy',
      isPackagedLikely: false,
      confidence: 0.88,
    },
    match: { source: 'none', product: null, confidence: 0 },
  });

  const payload = buildAnalyzePayloadForReviewItem(malayalamItem, []);
  assert.equal(payload.product.name, 'milk');
  assert.equal(payload.product.quantity, '500 ml');
  assert.deepEqual(payload.memberIds, []);
  assert.equal(payload.familyMemberId, null);
});

test('runBulkAnalyzeAndLog runs with 0, 1, or multiple members and continues when one item fails', async () => {
  const item1 = makeQuickItem({ id: 'i-1' });
  const item2 = makeQuickItem({
    id: 'i-2',
    rawText: '500 ml milk',
    parsed: {
      name: 'milk',
      englishName: 'milk',
      quantityValue: '500',
      unit: 'ml',
      category: 'Dairy',
      isPackagedLikely: true,
      confidence: 0.9,
    },
  });

  // 1. Zero members (general nutrition mode) + partial failure
  const progressCalls: number[] = [];
  const summaryNoMember = await runBulkAnalyzeAndLog({
    items: [item1, item2],
    memberIds: [],
    logPurchases: false,
    analyzeFn: async (payload) => {
      if (payload.rawEntryText === '2 kg basmati rice') {
        throw new Error('Simulated timeout for rice');
      }
      return { report: makeFakeReport(payload.product.name) };
    },
    onProgress: (done) => progressCalls.push(done),
  });

  assert.equal(summaryNoMember.generalNutritionOnly, true);
  assert.equal(summaryNoMember.succeededCount, 1);
  assert.equal(summaryNoMember.failedCount, 1);
  assert.equal(summaryNoMember.results[0].ok, false);
  assert.ok(summaryNoMember.results[0].error?.includes('Simulated timeout'));
  assert.equal(summaryNoMember.results[1].ok, true);
  assert.deepEqual(progressCalls, [1, 2]);

  // 2. Single member & multiple members
  const seenMemberIds: string[][] = [];
  const summaryMulti = await runBulkAnalyzeAndLog({
    items: [item1],
    memberIds: ['m-1', 'm-2'],
    logPurchases: false,
    analyzeFn: async (payload) => {
      seenMemberIds.push(payload.memberIds);
      return { report: makeFakeReport(payload.product.name) };
    },
  });
  assert.equal(summaryMulti.generalNutritionOnly, false);
  assert.deepEqual(seenMemberIds[0], ['m-1', 'm-2']);
});

test('buildPurchasePayloadForReviewItem and runBulkAnalyzeAndLog log purchases with null member when 0 or 2+ selected', async () => {
  const item = makeQuickItem({ id: 'p-1' });

  // 0 members -> familyMemberId: null, empty price defaults to 0
  const p0 = buildPurchasePayloadForReviewItem(item, 'fam-1', [], '');
  assert.equal(p0.familyId, 'fam-1');
  assert.equal(p0.familyMemberId, null);
  assert.equal(p0.familyMemberName, null);
  assert.equal(p0.unitPrice, 0);
  assert.equal(p0.quantity, 2);

  // 1 member -> familyMemberId: 'm-1'
  const p1 = buildPurchasePayloadForReviewItem(item, 'fam-1', ['m-1'], '145');
  assert.equal(p1.familyMemberId, 'm-1');
  assert.equal(p1.unitPrice, 145);

  // 2 members -> familyMemberId: null, familyMemberName: 'Multiple members'
  const p2 = buildPurchasePayloadForReviewItem(item, 'fam-1', ['m-1', 'm-2'], '80');
  assert.equal(p2.familyMemberId, null);
  assert.equal(p2.familyMemberName, 'Multiple members');

  // Full runBulkAnalyzeAndLog with logPurchases: true and no member selected
  const createdPurchases: unknown[] = [];
  const summary = await runBulkAnalyzeAndLog({
    items: [item],
    memberIds: [],
    logPurchases: true,
    familyId: 'fam-1',
    pricesById: {},
    analyzeFn: async (payload) => ({ report: makeFakeReport(payload.product.name) }),
    createPurchaseFn: async (payload) => {
      createdPurchases.push(payload);
      return { purchase: payload };
    },
  });

  assert.equal(summary.loggedCount, 1);
  assert.equal(summary.results[0].purchaseLogged, true);
  assert.equal(createdPurchases.length, 1);
});

test('QuickTextReviewTable renders results area and general-nutrition notice after bulk run', () => {
  const script = `
    import assert from 'node:assert/strict';
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';
    import { QuickTextReviewTable } from './src/components/manual-entry/QuickTextReviewTable.tsx';

    const html = renderToStaticMarkup(
      React.createElement(QuickTextReviewTable, {
        items: [{
          id: 'i1',
          rawText: '2 kg rice',
          parsed: { name: 'rice', englishName: 'rice', quantityValue: 2, unit: 'kg', category: 'Grains', isPackagedLikely: false, confidence: 0.9 },
          match: { source: 'none', product: null, confidence: 0 },
          alternatives: [],
          needsReview: false,
        }],
        orchestrationMode: 'deterministic_fallback',
        truncated: false,
        analyzing: false,
        statusMessage: '1 item ready',
        onUpdateItem: () => {},
        onSelectCandidate: () => {},
        onRemoveItem: () => {},
        onAddItem: () => {},
        onEditInGuided: () => {},
        onAnalyzeAll: () => {},
        onClearAll: () => {},
        noMemberSelected: true,
        hasFamily: true,
        bulkSummary: {
          results: [{
            itemId: 'i1',
            displayName: 'rice',
            rawText: '2 kg rice',
            quantityLabel: '2 kg',
            ok: true,
            purchaseLogged: true,
          }],
          succeededCount: 1,
          failedCount: 0,
          loggedCount: 1,
          generalNutritionOnly: true,
        },
      })
    );
    assert.ok(html.includes('No family member selected'));
    assert.ok(html.includes('Analyzed 1 of 1 item(s)'));
    assert.ok(html.includes('Logged 1 purchase'));
    assert.ok(html.includes('Purchase logged'));
  `;
  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });
});
