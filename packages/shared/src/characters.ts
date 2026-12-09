import { z } from 'zod';

export interface CharacterSummary {
  id: string;
  name: string;
  creator: string;
  tags: string[];
  /** Asset hash of the portrait; build URLs with assetUrl(). */
  avatar: string | null;
  createdAt: string;
}

export interface CharacterDetail extends CharacterSummary {
  nickname: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  alternateGreetings: string[];
  exampleMessages: string;
  creatorNotes: string;
  characterVersion: string;
  sourceUrl: string;
  sourceSpec: 'v1' | 'v2' | 'v3';
  hasLorebook: boolean;
}

export interface ImportResult {
  character: CharacterDetail;
  warnings: string[];
}

export const sourceUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((v) => v === '' || /^https?:\/\/[^\s]+$/i.test(v), 'Enter a full link starting with https://')
  .default('');

export type AssetVariant = 'thumb' | 'card' | 'original';
export const assetUrl = (hash: string, variant: AssetVariant = 'card') => `/api/assets/${hash}/${variant}`;
