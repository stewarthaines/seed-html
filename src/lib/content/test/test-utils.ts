/**
 * Test utilities for Translation Content System
 *
 * Provides mock objects and helper functions following existing project patterns
 * for testing the SampleContentGenerator in isolation.
 */

import { expect } from 'vitest';

/**
 * Assertion helpers for DemoChapter arrays
 */
export function expectDemoChapters(actual: any[], expectedCount: number = 1): void {
  expect(actual).toHaveLength(expectedCount);

  actual.forEach(chapter => {
    expect(chapter).toEqual({
      id: expect.any(String),
      title: expect.any(String),
      content: expect.any(String),
      linear: expect.any(Boolean),
      mediaType: 'application/xhtml+xml',
    });
  });
}
