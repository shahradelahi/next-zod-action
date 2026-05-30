import { z } from 'zod';

import {
  ActionError,
  type ActionClientOptions,
  type ActionResult,
  type MiddlewareFn,
  type ValidationErrors,
} from './index';

class ActionBuilder<TSchema extends z.ZodTypeAny, TContext, TMetadata> {
  #schema: TSchema;
  #middlewares: MiddlewareFn<any, any, TMetadata>[];
  #metadata: TMetadata;
  #handleServerError?: (error: unknown) => void;
  #defaultServerError?: string;
  #normalizeFormData: boolean;

  constructor(
    schema: TSchema,
    middlewares: MiddlewareFn<any, any, TMetadata>[],
    metadata: TMetadata,
    options: {
      handleServerError?: (error: unknown) => void;
      defaultServerError?: string;
      normalizeFormData?: boolean;
    } = {}
  ) {
    this.#schema = schema;
    this.#middlewares = middlewares;
    this.#metadata = metadata;
    this.#handleServerError = options.handleServerError;
    this.#defaultServerError = options.defaultServerError;
    this.#normalizeFormData = options.normalizeFormData ?? true;
  }

  use<TNewCtx>(middleware: MiddlewareFn<TContext, TNewCtx, TMetadata>) {
    return new ActionBuilder<TSchema, TContext & TNewCtx, TMetadata>(
      this.#schema,
      [...this.#middlewares, middleware as any],
      this.#metadata,
      {
        handleServerError: this.#handleServerError,
        defaultServerError: this.#defaultServerError,
        normalizeFormData: this.#normalizeFormData,
      }
    );
  }

  metadata(metadata: TMetadata) {
    return new ActionBuilder<TSchema, TContext, TMetadata>(
      this.#schema,
      this.#middlewares,
      metadata,
      {
        handleServerError: this.#handleServerError,
        defaultServerError: this.#defaultServerError,
        normalizeFormData: this.#normalizeFormData,
      }
    );
  }

  schema<S extends z.ZodTypeAny>(schema: S) {
    return new ActionBuilder<S, TContext, TMetadata>(schema, this.#middlewares, this.#metadata, {
      handleServerError: this.#handleServerError,
      defaultServerError: this.#defaultServerError,
      normalizeFormData: this.#normalizeFormData,
    });
  }

  action<TOutput>(
    handler: (opts: { parsedInput: z.infer<TSchema>; ctx: TContext }) => Promise<TOutput>
  ): (...args: any[]) => Promise<ActionResult<z.infer<TSchema>, TOutput>> {
    return async (...args: any[]): Promise<ActionResult<z.infer<TSchema>, TOutput>> => {
      try {
        let input: any;

        const formData = args.find((arg) => arg instanceof FormData);
        if (formData) {
          input = parseFormData(formData, this.#normalizeFormData);
          for (const arg of args) {
            if (arg !== formData && typeof arg === 'object' && arg !== null) {
              Object.assign(input, arg);
            }
          }
        } else {
          input = args[args.length - 1];
        }

        const validationResult = await this.#schema.safeParseAsync(input);

        if (!validationResult.success) {
          return {
            success: false,
            error: 'Validation failed',
            validationErrors: validationResult.error.flatten().fieldErrors as ValidationErrors<
              z.infer<TSchema>
            >,
          };
        }

        const runMiddleware = async (
          index: number,
          currentCtx: any
        ): Promise<ActionResult<any, TOutput>> => {
          if (index >= this.#middlewares.length) {
            const data = await handler({
              parsedInput: validationResult.data,
              ctx: currentCtx as TContext,
            });
            return { success: true, data };
          }

          const middleware = this.#middlewares[index];

          if (!middleware) {
            return runMiddleware(index + 1, currentCtx);
          }

          return middleware({
            ctx: currentCtx,
            metadata: this.#metadata,
            next: async (opts) => {
              return runMiddleware(index + 1, { ...currentCtx, ...opts?.ctx });
            },
          });
        };

        return await runMiddleware(0, {} as TContext);
      } catch (error) {
        if (error instanceof ActionError) {
          return {
            success: false,
            error: error.message,
            serverError: true,
          };
        }

        if (this.#handleServerError) {
          this.#handleServerError(error);
        } else {
          // eslint-disable-next-line no-console
          console.error('❌ Action Server Error:', error);
        }

        return {
          success: false,
          error: this.#defaultServerError ?? 'Internal Server Error',
          serverError: true,
        };
      }
    };
  }
}

function parseFormData(formData: FormData, normalize = true) {
  const output: Record<string, any> = {};

  for (const [key, value] of formData.entries()) {
    const parts = key.match(/[^.[\]]+/g);
    if (!parts) continue;

    const normalizedValue = value === '' && normalize ? undefined : value;
    if (normalizedValue === undefined) continue;

    let current = output;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i] as string;
      if (part === '__proto__' || part === 'constructor' || part === 'prototype') continue;

      const isLast = i === parts.length - 1;

      if (isLast) {
        if (current[part] !== undefined) {
          if (Array.isArray(current[part])) {
            current[part].push(normalizedValue);
          } else {
            current[part] = [current[part], normalizedValue];
          }
        } else {
          current[part] = normalizedValue;
        }
      } else {
        if (!current[part]) {
          const nextPart = parts[i + 1] as string;
          current[part] = !isNaN(Number(nextPart)) ? [] : {};
        }
        current = current[part];
      }
    }
  }

  return output;
}

export function createActionClient<TMetadata = never>(
  options: ActionClientOptions<TMetadata> = {}
) {
  return new ActionBuilder<z.ZodTypeAny, Record<string, never>, TMetadata>(
    z.any(),
    [],
    undefined as unknown as TMetadata,
    {
      handleServerError: options.handleServerError,
      defaultServerError: options.defaultServerError,
      normalizeFormData: options.normalizeFormData,
    }
  );
}
