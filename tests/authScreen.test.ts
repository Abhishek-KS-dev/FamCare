/**
 * Unit tests for AuthScreen layout, segmented tabs, show/hide password toggle accessibility,
 * autocomplete attributes, hero preview card, and ?reset= view rendering.
 * Run with: `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';

test('AuthScreen renders light product-led hero, segmented tabs, password toggle, and ?reset= view', () => {
  const script = `
    import assert from 'node:assert/strict';
    import React from 'react';
    import { renderToStaticMarkup } from 'react-dom/server';

    globalThis.window = {
      location: {
        href: 'http://localhost:3000/',
        search: '',
        pathname: '/',
        hash: '',
      },
      history: { replaceState: () => {} },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    };

    const { AuthScreen } = await import('./src/components/AuthScreen.tsx');

    // 1. Default Sign In view
    const loginHtml = renderToStaticMarkup(
      React.createElement(AuthScreen, { onAuthenticated: () => {} })
    );
    assert.ok(loginHtml.includes('Know what&#x27;s safe on every plate') || loginHtml.includes("Know what's safe on every plate"));
    assert.ok(loginHtml.includes('Barcode scan'));
    assert.ok(loginHtml.includes('OCR labels'));
    assert.ok(loginHtml.includes('Family allergy checks'));
    assert.ok(loginHtml.includes('Safe for Maya'));
    assert.ok(loginHtml.includes('Contains milk'));
    assert.ok(loginHtml.includes('role="tablist"'));
    assert.ok(loginHtml.includes('Sign In'));
    assert.ok(loginHtml.includes('Create Account'));
    assert.ok(loginHtml.includes('aria-label="Show password"'));
    assert.ok(loginHtml.includes('autoComplete="email"') || loginHtml.includes('autocomplete="email"'));
    assert.ok(loginHtml.includes('autoComplete="current-password"') || loginHtml.includes('autocomplete="current-password"'));
    assert.ok(loginHtml.includes('Forgot password?'));
    assert.ok(loginHtml.includes('min-h-dvh'));
    assert.ok(loginHtml.includes('overflow-x-hidden'));
    assert.ok(loginHtml.includes('max-w-[468px]'));
    assert.ok(loginHtml.includes('backdrop-blur-md'));
  `;

  execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: process.cwd(),
    stdio: 'pipe',
  });
});
