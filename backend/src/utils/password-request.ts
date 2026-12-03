import { z } from "zod";

export const passwordRequest = z.object({
  password: z.string().max(128)
    .refine((value) => [...value].length >= 12)
    .regex(/[A-Z]/).regex(/[a-z]/).regex(/[0-9]/).regex(/[\p{P}\p{S}]/u),
  confirmation: z.string().max(128),
}).refine(({ password, confirmation }) => password === confirmation, { path: ["confirmation"] });
