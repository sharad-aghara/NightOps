import { z } from 'zod';

const configSchema = z.object({
  modelProvider: z.string().default('google'),
  modelId: z.string().default('gemini-3.1-flash-lite'),
  dataDir: z.string().default('./data'),
});

export const config = configSchema.parse({
  modelProvider: process.env.MODEL_PROVIDER,
  modelId: process.env.MODEL_ID,
  dataDir: process.env.DATA_DIR,
});
