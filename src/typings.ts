export type ValidationErrors<T> = {
  [K in keyof T]?: string[];
} & { [key: string]: string[] };

export type ActionResult<TInput, TOutput> =
  | {
      success: true;
      data: TOutput;
    }
  | {
      success: false;
      error: string;
      validationErrors?: ValidationErrors<TInput>;
      serverError?: boolean;
    };

export type MiddlewareFn<TContext, TNewCtx, TMetadata> = (opts: {
  ctx: TContext;
  metadata: TMetadata;
  next: (opts: { ctx: TNewCtx }) => Promise<ActionResult<any, any>>;
}) => Promise<ActionResult<any, any>>;

export interface ActionClientOptions<TMetadata> {
  handleServerError?: (error: unknown) => void;
  defaultServerError?: string;
  defineMetadata?: () => TMetadata;
  normalizeFormData?: boolean;
}

export type InferInput<T> = T extends (input: infer I) => Promise<ActionResult<any, any>>
  ? I
  : never;

export type InferOutput<T> = T extends (input: any) => Promise<ActionResult<any, infer O>>
  ? O
  : never;
