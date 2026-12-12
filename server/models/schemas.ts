/**
 * Mongoose database schemas and models for MongoDB persistence (users, families,
 * family members, purchase history, and monthly budgets), used by `server/db/store.ts`.
 */
import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface IUserDoc extends Document {
  name: string;
  email: string;
  passwordHash: string;
  currency: string;
  emailVerified?: boolean;
  verificationTokenHash?: string | null;
  verificationExpires?: Date | null;
  resetTokenHash?: string | null;
  resetExpires?: Date | null;
  tokenVersion?: number;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUserDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    currency: { type: String, default: 'USD', maxlength: 10 },
    emailVerified: { type: Boolean, default: false },
    verificationTokenHash: { type: String, default: null, index: true },
    verificationExpires: { type: Date, default: null },
    resetTokenHash: { type: String, default: null, index: true },
    resetExpires: { type: Date, default: null },
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export interface IFamilyDoc extends Document {
  userId: mongoose.Types.ObjectId;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

const FamilySchema = new Schema<IFamilyDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
  },
  { timestamps: true }
);

export interface IFamilyMemberDoc extends Document {
  familyId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  name: string;
  age: number | null;
  allergies: string[];
  dietaryRestrictions: string[];
  foodsToAvoid: string[];
  nutritionalPreferences: string[];
  conditions?: string[];
  autoAdded?: Record<string, string[]>;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const FamilyMemberSchema = new Schema<IFamilyMemberDoc>(
  {
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    age: { type: Number, default: null, min: 0, max: 130 },
    allergies: { type: [String], default: [] },
    dietaryRestrictions: { type: [String], default: [] },
    foodsToAvoid: { type: [String], default: [] },
    nutritionalPreferences: { type: [String], default: [] },
    conditions: { type: [String], default: [] },
    autoAdded: { type: Schema.Types.Mixed, default: {} },
    notes: { type: String, default: '', trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

export interface IPurchaseHistoryDoc extends Document {
  userId: mongoose.Types.ObjectId;
  familyId: mongoose.Types.ObjectId;
  familyMemberId: mongoose.Types.ObjectId | null;
  familyMemberName: string | null;
  barcode: string | null;
  productName: string;
  brand: string | null;
  category: string;
  source: 'open_food_facts' | 'ocr_verified' | 'manual_entry' | 'ifct_2017' | 'prepared_dish_db';
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  nutriScore: string | null;
  purchasedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PurchaseHistorySchema = new Schema<IPurchaseHistoryDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', required: true, index: true },
    familyMemberId: { type: Schema.Types.ObjectId, ref: 'FamilyMember', default: null },
    familyMemberName: { type: String, default: null, maxlength: 80 },
    barcode: { type: String, default: null, maxlength: 32 },
    productName: { type: String, required: true, trim: true, maxlength: 200 },
    brand: { type: String, default: null, maxlength: 120 },
    category: { type: String, default: 'Uncategorized', maxlength: 120 },
    source: {
      type: String,
      enum: ['open_food_facts', 'ocr_verified', 'manual_entry', 'ifct_2017', 'prepared_dish_db'],
      default: 'open_food_facts',
    },
    quantity: { type: Number, required: true, min: 0.01, default: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    totalPrice: { type: Number, required: true, min: 0 },
    nutriScore: { type: String, default: null, maxlength: 5 },
    purchasedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

export interface IMonthlyBudgetDoc extends Document {
  userId: mongoose.Types.ObjectId;
  familyId: mongoose.Types.ObjectId;
  month: string;
  budgetLimit: number;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
}

const MonthlyBudgetSchema = new Schema<IMonthlyBudgetDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', required: true, index: true },
    month: { type: String, required: true, match: /^\d{4}-\d{2}$/ },
    budgetLimit: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'USD', maxlength: 10 },
  },
  { timestamps: true }
);

export interface IAgentMemoryDoc extends Document {
  userId: mongoose.Types.ObjectId;
  familyId: mongoose.Types.ObjectId;
  kind: 'preference' | 'rejection' | 'note';
  content: string;
  productRef: string | null;
  createdAt: Date;
}

const AgentMemorySchema = new Schema<IAgentMemoryDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', required: true, index: true },
    kind: {
      type: String,
      enum: ['preference', 'rejection', 'note'],
      required: true,
    },
    content: { type: String, required: true, trim: true, maxlength: 500 },
    productRef: { type: String, default: null, trim: true, maxlength: 160 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface IPendingActionDoc extends Document {
  userId: mongoose.Types.ObjectId;
  familyId: mongoose.Types.ObjectId;
  type: 'log_purchase' | 'add_to_shopping_list';
  status: 'pending' | 'confirmed' | 'rejected';
  title: string;
  description: string;
  payload: Record<string, unknown>;
  createdAt: Date;
  resolvedAt: Date | null;
}

const PendingActionSchema = new Schema<IPendingActionDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', required: true, index: true },
    type: { type: String, enum: ['log_purchase', 'add_to_shopping_list'], required: true },
    status: { type: String, enum: ['pending', 'confirmed', 'rejected'], default: 'pending', index: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 500 },
    payload: { type: Schema.Types.Mixed, default: {} },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export interface IShoppingListItemDoc extends Document {
  userId: mongoose.Types.ObjectId;
  familyId: mongoose.Types.ObjectId;
  name: string;
  category: string;
  quantity: string;
  estimatedPrice: number | null;
  barcode: string | null;
  notes: string | null;
  checked: boolean;
  createdAt: Date;
}

const ShoppingListItemSchema = new Schema<IShoppingListItemDoc>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    familyId: { type: Schema.Types.ObjectId, ref: 'Family', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 200 },
    category: { type: String, default: 'Uncategorized', trim: true, maxlength: 120 },
    quantity: { type: String, default: '1', trim: true, maxlength: 60 },
    estimatedPrice: { type: Number, default: null, min: 0 },
    barcode: { type: String, default: null, maxlength: 32 },
    notes: { type: String, default: null, maxlength: 300 },
    checked: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

MonthlyBudgetSchema.index({ userId: 1, familyId: 1, month: 1 }, { unique: true });
FamilyMemberSchema.index({ userId: 1, familyId: 1 });
PurchaseHistorySchema.index({ userId: 1, familyId: 1, purchasedAt: -1 });
AgentMemorySchema.index({ userId: 1, familyId: 1, createdAt: -1 });
PendingActionSchema.index({ userId: 1, familyId: 1, createdAt: -1 });
ShoppingListItemSchema.index({ userId: 1, familyId: 1, createdAt: -1 });

export const UserModel: Model<IUserDoc> =
  (mongoose.models.User as Model<IUserDoc>) || mongoose.model<IUserDoc>('User', UserSchema);

export const FamilyModel: Model<IFamilyDoc> =
  (mongoose.models.Family as Model<IFamilyDoc>) || mongoose.model<IFamilyDoc>('Family', FamilySchema);

export const FamilyMemberModel: Model<IFamilyMemberDoc> =
  (mongoose.models.FamilyMember as Model<IFamilyMemberDoc>) ||
  mongoose.model<IFamilyMemberDoc>('FamilyMember', FamilyMemberSchema);

export const PurchaseHistoryModel: Model<IPurchaseHistoryDoc> =
  (mongoose.models.PurchaseHistory as Model<IPurchaseHistoryDoc>) ||
  mongoose.model<IPurchaseHistoryDoc>('PurchaseHistory', PurchaseHistorySchema);

export const MonthlyBudgetModel: Model<IMonthlyBudgetDoc> =
  (mongoose.models.MonthlyBudget as Model<IMonthlyBudgetDoc>) ||
  mongoose.model<IMonthlyBudgetDoc>('MonthlyBudget', MonthlyBudgetSchema);

export const AgentMemoryModel: Model<IAgentMemoryDoc> =
  (mongoose.models.AgentMemory as Model<IAgentMemoryDoc>) ||
  mongoose.model<IAgentMemoryDoc>('AgentMemory', AgentMemorySchema);

export const PendingActionModel: Model<IPendingActionDoc> =
  (mongoose.models.PendingAction as Model<IPendingActionDoc>) ||
  mongoose.model<IPendingActionDoc>('PendingAction', PendingActionSchema);

export const ShoppingListItemModel: Model<IShoppingListItemDoc> =
  (mongoose.models.ShoppingListItem as Model<IShoppingListItemDoc>) ||
  mongoose.model<IShoppingListItemDoc>('ShoppingListItem', ShoppingListItemSchema);

/**
 * Validation schema / types for manual food intelligence requests.
 */
export interface ManualAnalysisRequestPayload {
  taskType: 'manual_analysis';
  product: Record<string, unknown>;
  familyMemberId?: string | null;
  requestAlternatives?: boolean;
  rawEntryText?: string | null;
}

/**
 * Checks whether an incoming manual analysis request body has a valid product object
 * and extracts any optional raw natural-language entry text.
 *
 * @param data - Unknown request body received from the client.
 * @returns Object with `valid` boolean and sanitized `rawEntryText` if present.
 */
export function validateManualAnalysisPayload(data: unknown): { valid: boolean; rawEntryText?: string | null } {
  if (!data || typeof data !== 'object') return { valid: false };
  const d = data as Record<string, unknown>;
  const rawEntryText = typeof d.rawEntryText === 'string' ? d.rawEntryText.trim() : null;
  return { valid: Boolean(d.product && typeof d.product === 'object'), rawEntryText };
}
