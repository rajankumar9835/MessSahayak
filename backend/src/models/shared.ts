import type { Schema } from 'mongoose';

export const MEALS = ['breakfast', 'lunch', 'dinner'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_STATUSES = ['not_marked', 'ate', 'absent', 'off'] as const;
export type MealStatus = (typeof MEAL_STATUSES)[number];
export const ACADEMIC_YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year', 'Other'] as const;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Maps _id -> id and strips __v in JSON output. */
export const jsonTransform = (_doc: unknown, ret: Record<string, any>) => {
  ret.id = String(ret._id);
  delete ret._id;
  delete ret.__v;
  return ret;
};
export const schemaOptions = { timestamps: true, toJSON: { transform: jsonTransform } } as const;
export type AnySchema = Schema;
