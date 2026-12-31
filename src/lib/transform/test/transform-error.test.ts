import { describe, it, expect } from 'vitest';
import { TransformError } from '../transform-error.js';

describe('TransformError', () => {
  describe('constructor()', () => {
    it('should create error with all details', () => {
      const details = {
        stage: 'text' as const,
        message: 'Transform failed',
        scriptName: 'markdown-transform.js',
        line: 42,
        column: 15,
        stack: 'Error: Transform failed\n    at transformText (markdown-transform.js:42:15)',
      };

      const error = new TransformError(details);

      expect(error.stage).toBe('text');
      expect(error.message).toBe('Transform failed');
      expect(error.scriptName).toBe('markdown-transform.js');
      expect(error.line).toBe(42);
      expect(error.column).toBe(15);
      expect(error.stack).toContain('Transform failed');
    });

    it('should create error with minimal details', () => {
      const details = {
        stage: 'dom' as const,
        message: 'DOM manipulation failed',
      };

      const error = new TransformError(details);

      expect(error.stage).toBe('dom');
      expect(error.message).toBe('DOM manipulation failed');
      expect(error.scriptName).toBeUndefined();
      expect(error.line).toBeUndefined();
      expect(error.column).toBeUndefined();
    });

    it('should keep the message and position exactly as given', () => {
      const message = 'Error with "quotes" & <tags>\nSecond line 🔥';
      const error = new TransformError({ stage: 'text', message, line: 0, column: 0 });

      expect(error.message).toBe(message);
      expect(error.line).toBe(0);
      expect(error.column).toBe(0);
    });

    it('should handle loading stage errors', () => {
      const details = {
        stage: 'loading' as const,
        message: 'Script not found',
        scriptName: 'missing-script.js',
      };

      const error = new TransformError(details);

      expect(error.stage).toBe('loading');
      expect(error.scriptName).toBe('missing-script.js');
    });

    it('should handle template stage errors', () => {
      const details = {
        stage: 'template' as const,
        message: 'Invalid template metadata',
      };

      const error = new TransformError(details);

      expect(error.stage).toBe('template');
      expect(error.message).toBe('Invalid template metadata');
    });
  });

  describe('Error inheritance', () => {
    it('should be instanceof Error', () => {
      const error = new TransformError({
        stage: 'text',
        message: 'Test error',
      });

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(TransformError);
    });

    it('should have correct name property', () => {
      const error = new TransformError({
        stage: 'text',
        message: 'Test error',
      });

      expect(error.name).toBe('TransformError');
    });

    it('should work with try-catch blocks', () => {
      let caughtError: any;

      try {
        throw new TransformError({
          stage: 'text',
          message: 'Test throw',
        });
      } catch (error) {
        caughtError = error;
      }

      expect(caughtError).toBeInstanceOf(TransformError);
      expect(caughtError.stage).toBe('text');
      expect(caughtError.message).toBe('Test throw');
    });

    it('should work with Promise rejections', async () => {
      const promise = Promise.reject(
        new TransformError({
          stage: 'dom',
          message: 'Async error',
        })
      );

      await expect(promise).rejects.toThrow(TransformError);
      await expect(promise).rejects.toHaveProperty('stage', 'dom');
    });
  });

  describe('Stage-specific behavior', () => {
    it('should handle all valid stages', () => {
      const stages = ['text', 'dom', 'template', 'loading'] as const;

      stages.forEach(stage => {
        const error = new TransformError({
          stage,
          message: `Error in ${stage} stage`,
        });

        expect(error.stage).toBe(stage);
      });
    });
  });
});
