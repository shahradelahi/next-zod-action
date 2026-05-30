import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { ActionError } from './index';
import { createActionClient } from './server';

describe('ActionBuilder', () => {
  it('should execute action with validated input', async () => {
    const action = createActionClient()
      .schema(z.object({ name: z.string() }))
      .action(async ({ parsedInput }) => {
        return `Hello, ${parsedInput.name}`;
      });

    const result = await action({ name: 'World' });
    expect(result).toEqual({ success: true, data: 'Hello, World' });
  });

  it('should return validation errors for invalid input', async () => {
    const action = createActionClient()
      .schema(z.object({ age: z.number() }))
      .action(async ({ parsedInput }) => {
        return parsedInput.age;
      });

    const result = await action({ age: 'invalid' } as any);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('Validation failed');
      expect(result.validationErrors).toHaveProperty('age');
    }
  });

  it('should execute middleware and inject context', async () => {
    const action = createActionClient()
      .use(async ({ next, ctx }) => {
        return next({ ctx: { ...ctx, userId: '123' } });
      })
      .schema(z.object({ title: z.string() }))
      .action(async ({ parsedInput, ctx }) => {
        return { title: parsedInput.title, userId: (ctx as any).userId };
      });

    const result = await action({ title: 'Test' });
    expect(result).toEqual({
      success: true,
      data: { title: 'Test', userId: '123' },
    });
  });

  it('should chain multiple middlewares and merge context (lego set)', async () => {
    const action = createActionClient()
      .use(async ({ next, ctx }) => {
        return next({ ctx: { ...ctx, logId: 'abc' } });
      })
      .use(async ({ ctx, next }) => {
        // ctx already has logId
        return next({ ctx: { ...ctx, userId: '123' } });
      })
      .schema(z.any())
      .action(async ({ ctx }) => {
        return ctx;
      });

    const result = await action({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({ logId: 'abc', userId: '123' });
    }
  });

  it('should handle server errors and sanitize message', async () => {
    const handleServerError = vi.fn();
    const action = createActionClient({ handleServerError })
      .schema(z.any())
      .action(async () => {
        throw new Error('Sensitive database error');
      });

    const result = await action({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('Internal Server Error');
      expect(result.serverError).toBe(true);
    }
    expect(handleServerError).toHaveBeenCalled();
  });

  it('should return ActionError message to client', async () => {
    const action = createActionClient()
      .schema(z.any())
      .action(async () => {
        throw new ActionError('User not found');
      });

    const result = await action({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('User not found');
      expect(result.serverError).toBe(true);
    }
  });

  it('should use custom defaultServerError', async () => {
    const action = createActionClient({
      defaultServerError: 'Something went wrong, please try again.',
    })
      .schema(z.any())
      .action(async () => {
        throw new Error('Unexpected error');
      });

    const result = await action({});
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('Something went wrong, please try again.');
    }
  });

  it('should handle metadata', async () => {
    const action = createActionClient<{ role: string }>()
      .metadata({ role: 'admin' })
      .use(async ({ metadata, next, ctx }) => {
        if (metadata.role !== 'admin') {
          return { success: false, error: 'Unauthorized' };
        }
        return next({ ctx });
      })
      .schema(z.any())
      .action(async () => {
        return 'Protected data';
      });

    const result = await action({});
    expect(result).toEqual({ success: true, data: 'Protected data' });

    const unauthorizedAction = createActionClient<{ role: string }>()
      .metadata({ role: 'user' })
      .use(async ({ metadata, next, ctx }) => {
        if (metadata.role !== 'admin') {
          return { success: false, error: 'Unauthorized' };
        }
        return next({ ctx });
      })
      .schema(z.any())
      .action(async () => {
        return 'Protected data';
      });

    const unauthorizedResult = await unauthorizedAction({});
    expect(unauthorizedResult).toEqual({ success: false, error: 'Unauthorized' });
  });

  it('should handle FormData input', async () => {
    const action = createActionClient()
      .schema(z.object({ name: z.string() }))
      .action(async ({ parsedInput }) => {
        return `Hello, ${parsedInput.name}`;
      });

    const formData = new FormData();
    formData.append('name', 'World');

    const result = await action(formData as any);
    expect(result).toEqual({ success: true, data: 'Hello, World' });
  });

  it('should handle nested FormData input', async () => {
    const action = createActionClient()
      .schema(
        z.object({
          user: z.object({
            name: z.string(),
          }),
          tags: z.array(z.string()),
        })
      )
      .action(async ({ parsedInput }) => {
        return parsedInput;
      });

    const formData = new FormData();
    formData.append('user.name', 'Shahrad');
    formData.append('tags[0]', 'nextjs');
    formData.append('tags[1]', 'zod');

    const result = await action(formData as any);
    expect(result).toEqual({
      success: true,
      data: {
        user: { name: 'Shahrad' },
        tags: ['nextjs', 'zod'],
      },
    });
  });

  it('should handle mixed FormData input (multiple values and indices)', async () => {
    const action = createActionClient()
      .schema(
        z.object({
          tags: z.array(z.string()),
          numbers: z.array(z.coerce.number()),
        })
      )
      .action(async ({ parsedInput }) => {
        return parsedInput;
      });

    const formData = new FormData();
    formData.append('tags', 'tag1');
    formData.append('tags', 'tag2');
    formData.append('numbers[0]', '1');
    formData.append('numbers[1]', '2');

    const result = await action(formData as any);
    expect(result).toEqual({
      success: true,
      data: {
        tags: ['tag1', 'tag2'],
        numbers: [1, 2],
      },
    });
  });

  it('should normalize empty strings to undefined by default', async () => {
    const action = createActionClient()
      .schema(z.object({ age: z.coerce.number().optional() }))
      .action(async ({ parsedInput }) => {
        return parsedInput.age;
      });

    const formData = new FormData();
    formData.append('age', '');

    const result = await action(formData);
    expect(result).toEqual({ success: true, data: undefined });
  });

  it('should not normalize empty strings if normalizeFormData is false', async () => {
    const action = createActionClient({ normalizeFormData: false })
      .schema(z.object({ name: z.string().optional() }))
      .action(async ({ parsedInput }) => {
        return parsedInput.name;
      });

    const formData = new FormData();
    formData.append('name', '');

    const result = await action(formData);
    expect(result).toEqual({ success: true, data: '' });
  });

  it('should handle implicit arrays (repeated keys)', async () => {
    const action = createActionClient()
      .schema(z.object({ tags: z.array(z.string()) }))
      .action(async ({ parsedInput }) => {
        return parsedInput.tags;
      });

    const formData = new FormData();
    formData.append('tags', 'a');
    formData.append('tags', 'b');

    const result = await action(formData);
    expect(result).toEqual({ success: true, data: ['a', 'b'] });
  });

  it('should handle multiple arguments and find FormData', async () => {
    const action = createActionClient()
      .schema(z.object({ id: z.string(), name: z.string() }))
      .action(async ({ parsedInput }) => {
        return parsedInput;
      });

    const formData = new FormData();
    formData.append('name', 'World');

    // Simulate bound action call: action({ id: '123' }, formData)
    const result = await (action as any)({ id: '123' }, formData);
    expect(result).toEqual({
      success: true,
      data: { id: '123', name: 'World' },
    });
  });
});
