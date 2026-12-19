import { z } from 'zod';
import { ACADEMIC_YEARS, MEALS, MEAL_STATUSES } from '../models/shared';
import { isValidDateStr } from '../utils/dates';

export const dateStr = z.string().refine(isValidDateStr, 'Use a valid date in YYYY-MM-DD format');
export const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const mealEnum = z.enum(MEALS);
export const mealStatus = z.enum(MEAL_STATUSES);
export const academicYear = z.enum(ACADEMIC_YEARS);
export const month = z.coerce.number().int().min(1).max(12);
export const year = z.coerce.number().int().min(2000).max(2100);
export const paise = z.number().int('Amount must be a whole number of paise').safe();
export const page = z.coerce.number().int().min(1).default(1);
export const limitOf = (def: number, max: number) => z.coerce.number().int().min(1).max(max).default(def);
export const optStr = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));
export const idParam = z.object({ id: objectId });
