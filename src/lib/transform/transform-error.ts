/**
 * Transform Pipeline Error Handling
 *
 * Carries the stage, script and position of a transform pipeline failure.
 */

export type TransformStage = 'loading' | 'text' | 'dom' | 'template';

export interface TransformErrorDetails {
  stage: TransformStage;
  message: string;
  scriptName?: string;
  line?: number;
  column?: number;
  stack?: string;
}

/**
 * Error class for transform pipeline failures
 *
 * Records which stage of the transformation failed, and where.
 */
export class TransformError extends Error {
  public readonly stage: TransformStage;
  public readonly scriptName?: string;
  public readonly line?: number;
  public readonly column?: number;

  constructor(details: TransformErrorDetails) {
    super(details.message);

    this.name = 'TransformError';
    this.stage = details.stage;
    this.scriptName = details.scriptName;
    this.line = details.line;
    this.column = details.column;

    if (details.stack) {
      this.stack = details.stack;
    }
  }
}
