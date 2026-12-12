import { z } from 'zod';

const email = z.string().trim().toLowerCase().email('Enter a valid email address').max(254);
const password = z
  .string()
  .min(12, 'Use at least 12 characters')
  .max(128, 'Use at most 128 characters');
export const loginSchema = z.object({ email, password }).strict();
export const registerSchema = loginSchema.extend({
  name: z.string().trim().min(1, 'Enter your name').max(80),
});
export const workspaceSchema = z
  .object({ name: z.string().trim().min(2, 'Use at least 2 characters').max(80) })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type WorkspaceInput = z.infer<typeof workspaceSchema>;
export interface CurrentUser {
  id: string;
  email: string;
  name: string;
}
export type WorkspaceRole = 'OWNER' | 'MEMBER';
export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  createdAt: string;
}
export interface ApiErrorResponse {
  statusCode: number;
  message: string;
  errors?: Record<string, string[]>;
}
