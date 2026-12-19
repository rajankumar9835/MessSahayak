import { z } from 'zod'
export type MealStatus = 'not_marked' | 'ate' | 'absent' | 'off'
export type Meal = 'breakfast' | 'lunch' | 'dinner'
export const MEALS: Meal[] = ['breakfast', 'lunch', 'dinner']
export const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year', 'Other'] as const
export type AcademicYear = (typeof YEARS)[number]
export interface User { id: string; name: string; email: string; role: 'admin' | 'owner' | 'staff'; messName?: string; phone?: string }
export interface Student {
  id: string; studentCode: string; name: string; roomNumber: string; academicYear: AcademicYear
  rollNumber?: string; phone?: string; joiningDate: string; leavingDate?: string | null
  status: 'active' | 'inactive'; notes?: string; createdAt: string; updatedAt: string
}
export interface DailyAttendance {
  studentId: string; date: string; breakfast: MealStatus; lunch: MealStatus; dinner: MealStatus
  notes?: string; updatedAt?: string; updatedBy?: string; version?: number
}
export interface DailyAttendanceRow {
  student: Pick<Student, 'id' | 'studentCode' | 'name' | 'roomNumber' | 'academicYear'> & { rollNumber?: string }
  attendance: DailyAttendance | null
}
export type Totals = Record<Meal, Record<MealStatus, number>>
// `totals` is an extension to the contract (per-meal counts for the whole day, ignoring search/filters).
export interface Meta { page: number; limit: number; total: number; totalPages: number; summary?: Totals }
export interface DashboardSummary {
  activeStudents: number; ateToday: number; notEatenToday: number; offToday?: number; breakfastCount: number; lunchCount: number; dinnerCount: number
  pendingToday: number; monthEstimatedBill?: number; paymentsThisMonth?: number; totalOutstanding?: number
}
export interface Envelope<T> { data: T; meta?: Meta }
export type DailyParams = {
  date: string; search?: string; academicYear?: string; filter?: string; meal?: string; page?: number; limit?: number
}
export type BulkBody = { date: string; meal: Meal | 'all'; action: 'mark_all_ate' | 'mark_unmarked_ate' | 'mark_unmarked_absent' | 'mark_off' | 'clear'; studentIds?: string[] }
export const loginSchema = z.object({ identifier: z.string().trim().min(3, 'Enter your mobile number or email'), password: z.string().min(1, 'Password is required') })
export type LoginInput = z.infer<typeof loginSchema>

export const studentFormSchema = z.object({
  name: z.string().trim().min(2, 'Name is required'), roomNumber: z.string().trim().min(1, 'Room is required'),
  academicYear: z.enum(YEARS), rollNumber: z.string().trim().max(40).optional(),
  phone: z.string().trim().regex(/^(\d{10})?$/, 'Phone must be 10 digits').optional(),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Joining date is required'), notes: z.string().max(500).optional(),
})
export type StudentInput = z.infer<typeof studentFormSchema>
export interface PricingVersion { id: string; dailyRate: number; missedDayRate: number; effectiveFrom: string; effectiveTo?: string | null }
export interface SettingsView {
  timezone: string; trackBreakfast: boolean; trackLunch: boolean; trackDinner: boolean; dueDays: number
  currentPricing: PricingVersion; history: PricingVersion[]
}
export type PricingPatch = Partial<Pick<SettingsView, 'timezone' | 'trackBreakfast' | 'trackLunch' | 'trackDinner' | 'dueDays'>> &
  { dailyRate?: number; missedDayRate?: number; effectiveFrom?: string }

export interface InvoiceLineItem { type: 'meal_charge' | 'service_charge' | 'extra_food' | 'adjustment'; description: string; quantity: number; unitAmount: number; amount: number }
export type InvoiceStatus = 'draft' | 'finalized' | 'partially_paid' | 'paid' | 'overdue'
export interface Invoice {
  id: string | null; invoiceNumber?: string; studentId: string; studentName: string; roomNumber: string; academicYear: string
  billingMonth: number; billingYear: number; periodStart: string; periodEnd: string; eligibleDays: number; attendedDays: number; missedDays: number
  unmarkedDays: number; unmarkedDates: string[]; offDays?: number; dailyRateSnapshot: number; missedDayRateSnapshot: number; mealCharge: number; serviceCharge: number
  extraFoodCharge: number; adjustments: number; totalAmount: number; amountPaid: number; balanceDue: number; status: InvoiceStatus; lineItems: InvoiceLineItem[]; isPreview?: boolean
  duesCleared?: boolean; clearedAt?: string; clearedByName?: string; waivedAmount?: number
}
export interface Payment {
  id: string; studentId: string; studentName: string; roomNumber: string; invoiceId: string; invoiceNumber: string; amount: number
  method: 'cash' | 'upi' | 'bank_transfer' | 'other'; reference?: string; paymentDate: string; notes?: string; status: 'valid' | 'reversed'; createdAt: string
}
