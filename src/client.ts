'use client';

import { useAction as useBaseAction, type UseActionOptions } from 'react-hook-action';

import type { ActionResult, InferOutput, ValidationErrors } from './index';

export interface UseActionOptionsExtended<
  T extends (input: any) => Promise<ActionResult<any, any>>,
> extends Omit<UseActionOptions<T, any>, 'onError'> {
  onSuccess?: (data: InferOutput<T>) => void;
  onError?: (error: string, validationErrors?: ValidationErrors<any>) => void;
}

/**
 * A custom React hook that wraps an action with loading state management.
 *
 * @template T - The type of the action being wrapped.
 * @param {string} actionKey - A unique key for the action.
 * @param {T} action - The action to be wrapped.
 * @param {UseActionOptionsExtended<T>} [options] - Options for the action hook.
 * @returns {ActionResult<T>} - An object containing the action state and methods to manage the action.
 */
export function useAction<T extends (input: any) => Promise<ActionResult<any, any>>>(
  actionKey: string,
  action: T,
  options: UseActionOptionsExtended<T> = {}
) {
  const {
    result,
    dispatch: baseDispatch,
    ...rest
  } = useBaseAction(actionKey, action, {
    initialResult: options.initialResult,
    ignoreErrors: options.ignoreErrors,
  });

  const dispatch = (async (...args: Parameters<T>) => {
    const res = await baseDispatch(...args);

    let actionResult: ActionResult<any, any>;
    if (res.data) {
      actionResult = res.data;
    } else {
      actionResult = {
        success: false,
        error: (res['error'] as any)?.message || 'Unknown Error',
      };
    }

    if (actionResult.success) {
      options.onSuccess?.(actionResult.data);
    } else {
      options.onError?.(actionResult.error, actionResult.validationErrors);
    }

    return actionResult;
  }) as T;

  const data = result?.success ? (result.data as InferOutput<T>) : undefined;
  const validationErrors = result?.success === false ? result.validationErrors : undefined;
  const error = result?.success === false ? result.error : undefined;

  return {
    ...rest,
    dispatch,
    execute: dispatch,
    result,
    data,
    validationErrors,
    error,
  };
}
