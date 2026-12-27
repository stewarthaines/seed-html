/**
 * JavaScript validation utilities for syntax checking
 *
 * Pure validation functions with no dependencies, suitable for use
 * across the application infrastructure layer.
 */

export class JavaScriptValidator {
  /**
   * Check that a script parses. It is never run: it may be a script from
   * someone else's book, and this is the app's own page. An error raised when
   * it does run shows in the preview.
   *
   * @param content - JavaScript source code to validate
   * @returns null if valid, error message if invalid
   */
  static validateSyntax(content: string): string | null {
    if (!content.trim()) return null; // Empty content is considered valid

    try {
      new Function(content);
      return null;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return error instanceof SyntaxError
        ? `JavaScript syntax error: ${message}`
        : `JavaScript validation error: ${message}`;
    }
  }

  /**
   * Determine if a file type should be validated as JavaScript
   *
   * @param fileType - File type identifier from component
   * @returns true if file should be validated as JavaScript
   */
  static shouldValidate(fileType: string): boolean {
    return fileType.includes('javascript') || fileType.includes('js');
  }
}
