export const EDITOR_NUMERIC_COMMIT_EVENT = "editorNumericCommit";

export interface EditorNumericStepOptions {
    integer?: boolean;
    min?: number;
    max?: number;
    step?: number;
}

export function stepEditorNumericValue(
    current: number,
    deltaSteps: number,
    options: EditorNumericStepOptions = {},
): number {
    const integer = options.integer ?? false;
    const min = options.min ?? Number.NEGATIVE_INFINITY;
    const max = options.max ?? Number.POSITIVE_INFINITY;
    const defaultStep = integer ? 1 : (min >= 0 && max <= 1 ? 0.05 : 1);
    const step = options.step && options.step > 0 ? options.step : defaultStep;
    const base = Number.isFinite(current) ? current : 0;
    let next = base + deltaSteps * step;
    if (integer) next = Math.round(next);
    else next = Math.round(next * 10_000) / 10_000;
    if (next < min) next = min;
    if (next > max) next = max;
    return Object.is(next, -0) ? 0 : next;
}
