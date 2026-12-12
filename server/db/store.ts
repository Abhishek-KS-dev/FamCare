/**
 * Data persistence abstraction layer supporting MongoDB via Mongoose when `MONGODB_URI` is set,
 * with automatic fallback to a local JSON file (`.nutritrack-local-db.json`).
 * Imports models from `server/models/schemas.ts` and is called by `server/routes/api.ts`.
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import {
  AgentMemoryModel,
  FamilyMemberModel,
  FamilyModel,
  MonthlyBudgetModel,
  PendingActionModel,
  PurchaseHistoryModel,
  ShoppingListItemModel,
  UserModel,
} from '../models/schemas.ts';
import type {
  AgentMemoryKind,
  AgentMemoryRecord,
  FamilyMemberRecord,
  FamilyRecord,
  MonthlyBudgetRecord,
  PendingActionRecord,
  PendingActionStatus,
  PendingActionType,
  PurchaseRecord,
  ShoppingListItemRecord,
  UserRecord,
} from '../types.ts';

interface LocalDatabaseFile {
  users: UserRecord[];
  families: FamilyRecord[];
  familyMembers: FamilyMemberRecord[];
  purchases: PurchaseRecord[];
  monthlyBudgets: MonthlyBudgetRecord[];
  agentMemories: AgentMemoryRecord[];
  pendingActions: PendingActionRecord[];
  shoppingList: ShoppingListItemRecord[];
}

const DATA_FILE_PATH = path.resolve(process.cwd(), '.nutritrack-local-db.json');

let storageMode: 'mongodb' | 'local_fallback' = 'local_fallback';
let connectionNotice = 'Using local JSON store (configure MONGODB_URI to connect to MongoDB Atlas/local MongoDB).';

/**
 * Generates a 24-character hexadecimal ID compatible with MongoDB ObjectId formatting
 * when storing records in the local JSON fallback file.
 *
 * @returns 24-character hex string.
 */
function newObjectIdHex(): string {
  return crypto.randomBytes(12).toString('hex');
}

/**
 * Reads and parses the local JSON database file from disk, returning empty collections
 * if the file does not exist or contains invalid JSON.
 *
 * @returns Parsed local database structure containing users, families, members, purchases, and budgets.
 */
function readLocalFile(): LocalDatabaseFile {
  try {
    if (!fs.existsSync(DATA_FILE_PATH)) {
      return { users: [], families: [], familyMembers: [], purchases: [], monthlyBudgets: [], agentMemories: [], pendingActions: [], shoppingList: [] };
    }
    const raw = fs.readFileSync(DATA_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LocalDatabaseFile>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      families: Array.isArray(parsed.families) ? parsed.families : [],
      familyMembers: Array.isArray(parsed.familyMembers) ? parsed.familyMembers : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      monthlyBudgets: Array.isArray(parsed.monthlyBudgets) ? parsed.monthlyBudgets : [],
      agentMemories: Array.isArray(parsed.agentMemories) ? parsed.agentMemories : [],
      pendingActions: Array.isArray(parsed.pendingActions) ? parsed.pendingActions : [],
      shoppingList: Array.isArray(parsed.shoppingList) ? parsed.shoppingList : [],
    };
  } catch {
    return { users: [], families: [], familyMembers: [], purchases: [], monthlyBudgets: [], agentMemories: [], pendingActions: [], shoppingList: [] };
  }
}

/**
 * Serializes and writes the entire local database object to `.nutritrack-local-db.json`.
 *
 * @param data - Updated database collections to persist on disk.
 * @returns Nothing.
 */
function writeLocalFile(data: LocalDatabaseFile): void {
  fs.writeFileSync(DATA_FILE_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

/**
 * Connects to MongoDB if `MONGODB_URI` is configured; otherwise falls back to the local
 * JSON file store so the app remains runnable without external database setup.
 *
 * @returns Object describing the active storage mode (`mongodb` or `local_fallback`) and status message.
 */
export async function initializeDatabase(): Promise<{
  mode: 'mongodb' | 'local_fallback';
  notice: string;
}> {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    storageMode = 'local_fallback';
    connectionNotice = 'MONGODB_URI is not set. Running with persistent local JSON store (Mongoose schemas ready).';
    return { mode: storageMode, notice: connectionNotice };
  }

  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    storageMode = 'mongodb';
    connectionNotice = 'Connected to MongoDB via Mongoose.';
    return { mode: storageMode, notice: connectionNotice };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown connection error';
    storageMode = 'local_fallback';
    connectionNotice = `MongoDB connection unavailable (${msg}). Running with persistent local JSON store.`;
    return { mode: storageMode, notice: connectionNotice };
  }
}

/**
 * Reports the current database storage mode and human-readable connection notice
 * for health checks and the Settings screen.
 *
 * @returns Object containing `mode` and `notice`.
 */
export function getStorageStatus() {
  return { mode: storageMode, notice: connectionNotice };
}

/**
 * Validates that an ID string matches the 24-character hexadecimal ObjectId format
 * before querying MongoDB or local records.
 *
 * @param id - Candidate record identifier string.
 * @returns `true` if `id` is a valid 24-hex-digit string, otherwise `false`.
 */
function isValidObjectId(id: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(id);
}

/**
 * Normalizes a raw MongoDB lean user document or local JSON user object into a `UserRecord`.
 * Treats legacy accounts missing the `emailVerified` field as already verified (`true`)
 * so existing users are never locked out after adding email verification.
 *
 * @param doc - Raw MongoDB document or local JSON user record.
 * @returns Normalized `UserRecord` with migration-safe defaults.
 */
function mapUserDoc(doc: {
  _id?: unknown;
  id?: string;
  name: string;
  email: string;
  passwordHash: string;
  currency?: string;
  emailVerified?: boolean;
  verificationTokenHash?: string | null;
  verificationExpires?: Date | string | null;
  resetTokenHash?: string | null;
  resetExpires?: Date | string | null;
  tokenVersion?: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}): UserRecord {
  const toIsoOrNull = (val: Date | string | null | undefined): string | null => {
    if (!val) return null;
    return val instanceof Date ? val.toISOString() : String(val);
  };

  return {
    id: doc._id ? String(doc._id) : String(doc.id),
    name: doc.name,
    email: doc.email,
    passwordHash: doc.passwordHash,
    currency: doc.currency || 'USD',
    // Migration-safe default: existing records with no `emailVerified` property stay verified.
    emailVerified: doc.emailVerified === undefined ? true : Boolean(doc.emailVerified),
    verificationTokenHash: doc.verificationTokenHash ?? null,
    verificationExpires: toIsoOrNull(doc.verificationExpires),
    resetTokenHash: doc.resetTokenHash ?? null,
    resetExpires: toIsoOrNull(doc.resetExpires),
    tokenVersion: typeof doc.tokenVersion === 'number' && Number.isFinite(doc.tokenVersion) ? doc.tokenVersion : 0,
    createdAt: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
    updatedAt: doc.updatedAt instanceof Date ? doc.updatedAt.toISOString() : String(doc.updatedAt),
  };
}

function mapFamilyDoc(d: {
  _id: unknown;
  userId: unknown;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}): FamilyRecord {
  return {
    id: String(d._id),
    userId: String(d.userId),
    name: d.name,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

function normalizeAutoAddedMap(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = raw instanceof Map ? Array.from(raw.entries()) : Object.entries(raw as Record<string, unknown>);
  const out: Record<string, string[]> = {};
  for (const [key, val] of entries) {
    if (typeof key !== 'string' || !key.trim() || !Array.isArray(val)) continue;
    const cleanList = val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (cleanList.length > 0) {
      out[key] = cleanList;
    }
  }
  return out;
}

function normalizeFamilyMemberRecord(m: FamilyMemberRecord): FamilyMemberRecord {
  return {
    ...m,
    conditions: Array.isArray(m.conditions) ? m.conditions : [],
    autoAdded: normalizeAutoAddedMap(m.autoAdded),
    notes: typeof m.notes === 'string' ? m.notes : '',
  };
}

function mapFamilyMemberDoc(d: {
  _id: unknown;
  familyId: unknown;
  userId: unknown;
  name: string;
  age?: number | null;
  allergies?: string[];
  dietaryRestrictions?: string[];
  foodsToAvoid?: string[];
  nutritionalPreferences?: string[];
  conditions?: string[];
  autoAdded?: unknown;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}): FamilyMemberRecord {
  return {
    id: String(d._id),
    familyId: String(d.familyId),
    userId: String(d.userId),
    name: d.name,
    age: d.age ?? null,
    allergies: d.allergies ?? [],
    dietaryRestrictions: d.dietaryRestrictions ?? [],
    foodsToAvoid: d.foodsToAvoid ?? [],
    nutritionalPreferences: d.nutritionalPreferences ?? [],
    conditions: Array.isArray(d.conditions) ? d.conditions : [],
    autoAdded: normalizeAutoAddedMap(d.autoAdded),
    notes: typeof d.notes === 'string' ? d.notes : '',
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

function mapPurchaseDoc(d: {
  _id: unknown;
  userId: unknown;
  familyId: unknown;
  familyMemberId?: unknown;
  familyMemberName?: string | null;
  barcode?: string | null;
  productName: string;
  brand?: string | null;
  category?: string;
  source: PurchaseRecord['source'];
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  nutriScore?: string | null;
  purchasedAt: Date;
  createdAt: Date;
}): PurchaseRecord {
  return {
    id: String(d._id),
    userId: String(d.userId),
    familyId: String(d.familyId),
    familyMemberId: d.familyMemberId ? String(d.familyMemberId) : null,
    familyMemberName: d.familyMemberName ?? null,
    barcode: d.barcode ?? null,
    productName: d.productName,
    brand: d.brand ?? null,
    category: d.category || 'Uncategorized',
    source: d.source,
    quantity: d.quantity,
    unitPrice: d.unitPrice,
    totalPrice: d.totalPrice,
    nutriScore: d.nutriScore ?? null,
    purchasedAt: d.purchasedAt.toISOString(),
    createdAt: d.createdAt.toISOString(),
  };
}

function mapBudgetDoc(d: {
  _id: unknown;
  userId: unknown;
  familyId: unknown;
  month: string;
  budgetLimit: number;
  currency?: string;
  createdAt: Date;
  updatedAt: Date;
}): MonthlyBudgetRecord {
  return {
    id: String(d._id),
    userId: String(d.userId),
    familyId: String(d.familyId),
    month: d.month,
    budgetLimit: d.budgetLimit,
    currency: d.currency || 'USD',
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

function mapAgentMemoryDoc(d: {
  _id: unknown;
  userId: unknown;
  familyId: unknown;
  kind: AgentMemoryKind;
  content: string;
  productRef?: string | null;
  createdAt: Date;
}): AgentMemoryRecord {
  return {
    id: String(d._id),
    userId: String(d.userId),
    familyId: String(d.familyId),
    kind: d.kind,
    content: d.content,
    productRef: d.productRef ?? null,
    createdAt: d.createdAt.toISOString(),
  };
}

function mapPendingActionDoc(d: {
  _id: unknown;
  userId: unknown;
  familyId: unknown;
  type: PendingActionType;
  status: PendingActionStatus;
  title: string;
  description: string;
  payload?: Record<string, unknown>;
  createdAt: Date;
  resolvedAt?: Date | null;
}): PendingActionRecord {
  return {
    id: String(d._id),
    userId: String(d.userId),
    familyId: String(d.familyId),
    type: d.type,
    status: d.status,
    title: d.title,
    description: d.description,
    payload: (d.payload && typeof d.payload === 'object' ? d.payload : {}) as Record<string, unknown>,
    createdAt: d.createdAt.toISOString(),
    resolvedAt: d.resolvedAt ? d.resolvedAt.toISOString() : null,
  };
}

function mapShoppingListItemDoc(d: {
  _id: unknown;
  userId: unknown;
  familyId: unknown;
  name: string;
  category?: string;
  quantity?: string;
  estimatedPrice?: number | null;
  barcode?: string | null;
  notes?: string | null;
  checked?: boolean;
  createdAt: Date;
}): ShoppingListItemRecord {
  return {
    id: String(d._id),
    userId: String(d.userId),
    familyId: String(d.familyId),
    name: d.name,
    category: d.category || 'Uncategorized',
    quantity: d.quantity || '1',
    estimatedPrice: d.estimatedPrice ?? null,
    barcode: d.barcode ?? null,
    notes: d.notes ?? null,
    checked: Boolean(d.checked),
    createdAt: d.createdAt.toISOString(),
  };
}

export const db = {
  users: {
    /**
     * Looks up a user account by normalized (trimmed, lowercase) email address.
     *
     * @param email - User's email address.
     * @returns Matching `UserRecord` or `null` if not found.
     */
    async findByEmail(email: string): Promise<UserRecord | null> {
      const normalized = email.trim().toLowerCase();
      if (storageMode === 'mongodb') {
        const doc = await UserModel.findOne({ email: normalized }).lean();
        if (!doc) return null;
        return mapUserDoc(doc);
      }
      const data = readLocalFile();
      const found = data.users.find((u) => u.email === normalized);
      return found ? mapUserDoc(found) : null;
    },

    /**
     * Looks up a user account by its unique ID.
     *
     * @param id - 24-hex-char user ID.
     * @returns Matching `UserRecord` or `null` if invalid/not found.
     */
    async findById(id: string): Promise<UserRecord | null> {
      if (!isValidObjectId(id)) return null;
      if (storageMode === 'mongodb') {
        const doc = await UserModel.findById(id).lean();
        if (!doc) return null;
        return mapUserDoc(doc);
      }
      const data = readLocalFile();
      const found = data.users.find((u) => u.id === id);
      return found ? mapUserDoc(found) : null;
    },

    /**
     * Looks up a user account matching a SHA-256 hashed email verification token.
     *
     * @param tokenHash - Hex-encoded SHA-256 digest of the verification token.
     * @returns Matching `UserRecord` or `null` if not found.
     */
    async findByVerificationTokenHash(tokenHash: string): Promise<UserRecord | null> {
      if (!tokenHash) return null;
      if (storageMode === 'mongodb') {
        const doc = await UserModel.findOne({ verificationTokenHash: tokenHash }).lean();
        if (!doc) return null;
        return mapUserDoc(doc);
      }
      const data = readLocalFile();
      const found = data.users.find((u) => u.verificationTokenHash === tokenHash);
      return found ? mapUserDoc(found) : null;
    },

    /**
     * Looks up a user account matching a SHA-256 hashed password reset token.
     *
     * @param tokenHash - Hex-encoded SHA-256 digest of the password reset token.
     * @returns Matching `UserRecord` or `null` if not found.
     */
    async findByResetTokenHash(tokenHash: string): Promise<UserRecord | null> {
      if (!tokenHash) return null;
      if (storageMode === 'mongodb') {
        const doc = await UserModel.findOne({ resetTokenHash: tokenHash }).lean();
        if (!doc) return null;
        return mapUserDoc(doc);
      }
      const data = readLocalFile();
      const found = data.users.find((u) => u.resetTokenHash === tokenHash);
      return found ? mapUserDoc(found) : null;
    },

    /**
     * Creates and persists a new user account record.
     *
     * @param input - Account details (`name`, `email`, hashed password, optional currency and verification fields).
     * @returns Newly created `UserRecord`.
     */
    async create(input: {
      name: string;
      email: string;
      passwordHash: string;
      currency?: string;
      emailVerified?: boolean;
      verificationTokenHash?: string | null;
      verificationExpires?: string | null;
    }): Promise<UserRecord> {
      const normalized = input.email.trim().toLowerCase();
      if (storageMode === 'mongodb') {
        const doc = await UserModel.create({
          name: input.name.trim(),
          email: normalized,
          passwordHash: input.passwordHash,
          currency: input.currency || 'USD',
          emailVerified: input.emailVerified ?? false,
          verificationTokenHash: input.verificationTokenHash ?? null,
          verificationExpires: input.verificationExpires ? new Date(input.verificationExpires) : null,
          resetTokenHash: null,
          resetExpires: null,
          tokenVersion: 0,
        });
        return mapUserDoc(doc.toObject());
      }
      const data = readLocalFile();
      const now = new Date().toISOString();
      const record: UserRecord = {
        id: newObjectIdHex(),
        name: input.name.trim(),
        email: normalized,
        passwordHash: input.passwordHash,
        currency: input.currency || 'USD',
        emailVerified: input.emailVerified ?? false,
        verificationTokenHash: input.verificationTokenHash ?? null,
        verificationExpires: input.verificationExpires ?? null,
        resetTokenHash: null,
        resetExpires: null,
        tokenVersion: 0,
        createdAt: now,
        updatedAt: now,
      };
      data.users.push(record);
      writeLocalFile(data);
      return record;
    },

    /**
     * Updates allowed profile, verification, reset-token, or password fields on a user record.
     *
     * @param id - Target user ID.
     * @param updates - Partial object of fields to overwrite.
     * @returns Updated `UserRecord`, or `null` if user does not exist.
     */
    async update(
      id: string,
      updates: Partial<
        Pick<
          UserRecord,
          | 'name'
          | 'currency'
          | 'passwordHash'
          | 'emailVerified'
          | 'verificationTokenHash'
          | 'verificationExpires'
          | 'resetTokenHash'
          | 'resetExpires'
          | 'tokenVersion'
        >
      >
    ): Promise<UserRecord | null> {
      if (!isValidObjectId(id)) return null;
      if (storageMode === 'mongodb') {
        const mongoSet: Record<string, unknown> = { ...updates };
        if ('verificationExpires' in updates) {
          mongoSet.verificationExpires = updates.verificationExpires
            ? new Date(updates.verificationExpires)
            : null;
        }
        if ('resetExpires' in updates) {
          mongoSet.resetExpires = updates.resetExpires ? new Date(updates.resetExpires) : null;
        }
        const doc = await UserModel.findByIdAndUpdate(id, { $set: mongoSet }, { new: true }).lean();
        if (!doc) return null;
        return mapUserDoc(doc);
      }
      const data = readLocalFile();
      const idx = data.users.findIndex((u) => u.id === id);
      if (idx === -1) return null;
      const merged = mapUserDoc({
        ...data.users[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      });
      data.users[idx] = merged;
      writeLocalFile(data);
      return merged;
    },
  },

  families: {
    /**
     * Lists all family groups owned by a user, ordered by creation time.
     *
     * @param userId - Authenticated owner's user ID.
     * @returns Array of `FamilyRecord` items belonging to the user.
     */
    async listByUser(userId: string): Promise<FamilyRecord[]> {
      if (!isValidObjectId(userId)) return [];
      if (storageMode === 'mongodb') {
        const docs = await FamilyModel.find({ userId }).sort({ createdAt: 1 }).lean();
        return docs.map(mapFamilyDoc);
      }
      const data = readLocalFile();
      return data.families.filter((f) => f.userId === userId);
    },

    /**
     * Finds a specific family group only if it belongs to the given user (ownership check).
     *
     * @param id - Family group ID.
     * @param userId - Authenticated owner's user ID.
     * @returns Matching `FamilyRecord` or `null` if not found or unauthorized.
     */
    async findOwnedById(id: string, userId: string): Promise<FamilyRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      if (storageMode === 'mongodb') {
        const d = await FamilyModel.findOne({ _id: id, userId }).lean();
        return d ? mapFamilyDoc(d) : null;
      }
      const data = readLocalFile();
      return data.families.find((f) => f.id === id && f.userId === userId) ?? null;
    },

    /**
     * Creates a new family group for a user.
     *
     * @param userId - Owner's user ID.
     * @param name - Display name for the household/family group.
     * @returns Newly created `FamilyRecord`.
     */
    async create(userId: string, name: string): Promise<FamilyRecord> {
      if (storageMode === 'mongodb') {
        const d = await FamilyModel.create({ userId, name: name.trim() });
        return mapFamilyDoc(d);
      }
      const data = readLocalFile();
      const now = new Date().toISOString();
      const rec: FamilyRecord = {
        id: newObjectIdHex(),
        userId,
        name: name.trim(),
        createdAt: now,
        updatedAt: now,
      };
      data.families.push(rec);
      writeLocalFile(data);
      return rec;
    },

    /**
     * Renames a family group if owned by the requesting user.
     *
     * @param id - Family group ID.
     * @param userId - Owner's user ID.
     * @param name - New family group name.
     * @returns Updated `FamilyRecord`, or `null` if not found/unauthorized.
     */
    async updateOwned(id: string, userId: string, name: string): Promise<FamilyRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      if (storageMode === 'mongodb') {
        const d = await FamilyModel.findOneAndUpdate(
          { _id: id, userId },
          { $set: { name: name.trim() } },
          { new: true }
        ).lean();
        return d ? mapFamilyDoc(d) : null;
      }
      const data = readLocalFile();
      const idx = data.families.findIndex((f) => f.id === id && f.userId === userId);
      if (idx === -1) return null;
      data.families[idx] = { ...data.families[idx], name: name.trim(), updatedAt: new Date().toISOString() };
      writeLocalFile(data);
      return data.families[idx];
    },

    /**
     * Deletes a user-owned family group and cascades removal to its family members.
     *
     * @param id - Family group ID to delete.
     * @param userId - Owner's user ID.
     * @returns `true` if deleted, `false` if not found/unauthorized.
     */
    async deleteOwned(id: string, userId: string): Promise<boolean> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return false;
      if (storageMode === 'mongodb') {
        const res = await FamilyModel.deleteOne({ _id: id, userId });
        if (res.deletedCount > 0) {
          await FamilyMemberModel.deleteMany({ familyId: id, userId });
          // Cascade: do not orphan purchase history, budgets, or agent memories (DATA-01).
          await PurchaseHistoryModel.deleteMany({ familyId: id, userId });
          await MonthlyBudgetModel.deleteMany({ familyId: id, userId });
          await AgentMemoryModel.deleteMany({ familyId: id, userId });
          await PendingActionModel.deleteMany({ familyId: id, userId });
          await ShoppingListItemModel.deleteMany({ familyId: id, userId });
          return true;
        }
        return false;
      }
      const data = readLocalFile();
      const before = data.families.length;
      data.families = data.families.filter((f) => !(f.id === id && f.userId === userId));
      if (data.families.length === before) return false;
      data.familyMembers = data.familyMembers.filter((m) => !(m.familyId === id && m.userId === userId));
      data.purchases = data.purchases.filter((p) => !(p.familyId === id && p.userId === userId));
      data.monthlyBudgets = data.monthlyBudgets.filter((b) => !(b.familyId === id && b.userId === userId));
      data.agentMemories = data.agentMemories.filter((m) => !(m.familyId === id && m.userId === userId));
      data.pendingActions = data.pendingActions.filter((a) => !(a.familyId === id && a.userId === userId));
      data.shoppingList = data.shoppingList.filter((s) => !(s.familyId === id && s.userId === userId));
      writeLocalFile(data);
      return true;
    },
  },

  familyMembers: {
    /**
     * Lists family member dietary profiles for a user, optionally filtered to one family group.
     *
     * @param userId - Owner's user ID.
     * @param familyId - Optional family group ID filter.
     * @returns Array of matching `FamilyMemberRecord` profiles.
     */
    async listByUser(userId: string, familyId?: string): Promise<FamilyMemberRecord[]> {
      if (!isValidObjectId(userId)) return [];
      if (storageMode === 'mongodb') {
        const filter: Record<string, string> = { userId };
        if (familyId && isValidObjectId(familyId)) filter.familyId = familyId;
        const docs = await FamilyMemberModel.find(filter).sort({ createdAt: 1 }).lean();
        return docs.map(mapFamilyMemberDoc);
      }
      const data = readLocalFile();
      return data.familyMembers
        .filter((m) => m.userId === userId && (!familyId || m.familyId === familyId))
        .map(normalizeFamilyMemberRecord);
    },

    /**
     * Retrieves a single family member profile only if owned by the specified user.
     *
     * @param id - Family member ID.
     * @param userId - Authenticated owner's user ID.
     * @returns Matching `FamilyMemberRecord` or `null` if missing/unauthorized.
     */
    async findOwnedById(id: string, userId: string): Promise<FamilyMemberRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      if (storageMode === 'mongodb') {
        const d = await FamilyMemberModel.findOne({ _id: id, userId }).lean();
        return d ? mapFamilyMemberDoc(d) : null;
      }
      const data = readLocalFile();
      const found = data.familyMembers.find((m) => m.id === id && m.userId === userId);
      return found ? normalizeFamilyMemberRecord(found) : null;
    },

    /**
     * Creates a new family member health/dietary profile.
     *
     * @param input - Member fields (`familyId`, `userId`, `name`, `age`, allergies, restrictions, preferences, conditions, autoAdded, notes).
     * @returns Newly persisted `FamilyMemberRecord`.
     */
    async create(input: Omit<FamilyMemberRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<FamilyMemberRecord> {
      const normalizedInput = {
        ...input,
        conditions: Array.isArray(input.conditions) ? input.conditions : [],
        autoAdded: normalizeAutoAddedMap(input.autoAdded),
        notes: typeof input.notes === 'string' ? input.notes : '',
      };
      if (storageMode === 'mongodb') {
        const d = await FamilyMemberModel.create(normalizedInput);
        return mapFamilyMemberDoc(d);
      }
      const data = readLocalFile();
      const now = new Date().toISOString();
      const rec: FamilyMemberRecord = {
        ...normalizedInput,
        id: newObjectIdHex(),
        createdAt: now,
        updatedAt: now,
      };
      data.familyMembers.push(rec);
      writeLocalFile(data);
      return rec;
    },

    /**
     * Updates an existing family member profile if owned by the user.
     *
     * @param id - Family member ID.
     * @param userId - Owner's user ID.
     * @param updates - Partial profile fields to modify.
     * @returns Updated `FamilyMemberRecord`, or `null` if not found/unauthorized.
     */
    async updateOwned(
      id: string,
      userId: string,
      updates: Partial<
        Pick<
          FamilyMemberRecord,
          | 'name'
          | 'age'
          | 'allergies'
          | 'dietaryRestrictions'
          | 'foodsToAvoid'
          | 'nutritionalPreferences'
          | 'conditions'
          | 'autoAdded'
          | 'notes'
          | 'familyId'
        >
      >
    ): Promise<FamilyMemberRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      if (storageMode === 'mongodb') {
        const d = await FamilyMemberModel.findOneAndUpdate(
          { _id: id, userId },
          { $set: updates },
          { new: true }
        ).lean();
        return d ? mapFamilyMemberDoc(d) : null;
      }
      const data = readLocalFile();
      const idx = data.familyMembers.findIndex((m) => m.id === id && m.userId === userId);
      if (idx === -1) return null;
      data.familyMembers[idx] = normalizeFamilyMemberRecord({
        ...data.familyMembers[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      });
      writeLocalFile(data);
      return data.familyMembers[idx];
    },

    /**
     * Deletes a user-owned family member profile.
     *
     * @param id - Family member ID.
     * @param userId - Owner's user ID.
     * @returns `true` if deleted, otherwise `false`.
     */
    async deleteOwned(id: string, userId: string): Promise<boolean> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return false;
      if (storageMode === 'mongodb') {
        const res = await FamilyMemberModel.deleteOne({ _id: id, userId });
        return res.deletedCount > 0;
      }
      const data = readLocalFile();
      const before = data.familyMembers.length;
      data.familyMembers = data.familyMembers.filter((m) => !(m.id === id && m.userId === userId));
      if (data.familyMembers.length === before) return false;
      writeLocalFile(data);
      return true;
    },
  },

  purchases: {
    /**
     * Lists food purchases owned by a user (newest first), optionally scoped to one family group.
     *
     * @param userId - Owner's user ID.
     * @param familyId - Optional family group ID filter.
     * @returns Sorted array of `PurchaseRecord` items.
     */
    async listByUser(userId: string, familyId?: string): Promise<PurchaseRecord[]> {
      if (!isValidObjectId(userId)) return [];
      if (storageMode === 'mongodb') {
        const filter: Record<string, string> = { userId };
        if (familyId && isValidObjectId(familyId)) filter.familyId = familyId;
        const docs = await PurchaseHistoryModel.find(filter).sort({ purchasedAt: -1 }).lean();
        return docs.map(mapPurchaseDoc);
      }
      const data = readLocalFile();
      return data.purchases
        .filter((p) => p.userId === userId && (!familyId || p.familyId === familyId))
        .sort((a, b) => new Date(b.purchasedAt).getTime() - new Date(a.purchasedAt).getTime());
    },

    /**
     * Saves a new food purchase record to the user's ledger.
     *
     * @param input - Purchase details (product, quantity, unit price, total price, date).
     * @returns Created `PurchaseRecord`.
     */
    async create(input: Omit<PurchaseRecord, 'id' | 'createdAt'>): Promise<PurchaseRecord> {
      if (storageMode === 'mongodb') {
        const d = await PurchaseHistoryModel.create({
          ...input,
          purchasedAt: new Date(input.purchasedAt),
        });
        return mapPurchaseDoc(d);
      }
      const data = readLocalFile();
      const rec: PurchaseRecord = {
        ...input,
        id: newObjectIdHex(),
        createdAt: new Date().toISOString(),
      };
      data.purchases.push(rec);
      writeLocalFile(data);
      return rec;
    },

    /**
     * Deletes a purchase record if it belongs to the requesting user.
     *
     * @param id - Purchase record ID.
     * @param userId - Owner's user ID.
     * @returns `true` if deleted, otherwise `false`.
     */
    async deleteOwned(id: string, userId: string): Promise<boolean> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return false;
      if (storageMode === 'mongodb') {
        const res = await PurchaseHistoryModel.deleteOne({ _id: id, userId });
        return res.deletedCount > 0;
      }
      const data = readLocalFile();
      const before = data.purchases.length;
      data.purchases = data.purchases.filter((p) => !(p.id === id && p.userId === userId));
      if (data.purchases.length === before) return false;
      writeLocalFile(data);
      return true;
    },
  },

  budgets: {
    /**
     * Lists monthly budget configurations for a user (newest month first), optionally for one family group.
     *
     * @param userId - Owner's user ID.
     * @param familyId - Optional family group ID filter.
     * @returns Array of `MonthlyBudgetRecord` items.
     */
    async listByUser(userId: string, familyId?: string): Promise<MonthlyBudgetRecord[]> {
      if (!isValidObjectId(userId)) return [];
      if (storageMode === 'mongodb') {
        const filter: Record<string, string> = { userId };
        if (familyId && isValidObjectId(familyId)) filter.familyId = familyId;
        const docs = await MonthlyBudgetModel.find(filter).sort({ month: -1 }).lean();
        return docs.map(mapBudgetDoc);
      }
      const data = readLocalFile();
      return data.monthlyBudgets
        .filter((b) => b.userId === userId && (!familyId || b.familyId === familyId))
        .sort((a, b) => b.month.localeCompare(a.month));
    },

    /**
     * Creates or updates (upserts) the monthly grocery spending limit for a family and `YYYY-MM` month.
     *
     * @param input - Budget owner, family ID, `month` string (`YYYY-MM`), `budgetLimit`, and `currency`.
     * @returns Saved `MonthlyBudgetRecord`.
     */
    async upsert(input: {
      userId: string;
      familyId: string;
      month: string;
      budgetLimit: number;
      currency: string;
    }): Promise<MonthlyBudgetRecord> {
      if (storageMode === 'mongodb') {
        const d = await MonthlyBudgetModel.findOneAndUpdate(
          { userId: input.userId, familyId: input.familyId, month: input.month },
          { $set: { budgetLimit: input.budgetLimit, currency: input.currency } },
          { upsert: true, new: true }
        ).lean();
        return mapBudgetDoc(d!);
      }
      const data = readLocalFile();
      const now = new Date().toISOString();
      const idx = data.monthlyBudgets.findIndex(
        (b) => b.userId === input.userId && b.familyId === input.familyId && b.month === input.month
      );
      if (idx !== -1) {
        data.monthlyBudgets[idx] = {
          ...data.monthlyBudgets[idx],
          budgetLimit: input.budgetLimit,
          currency: input.currency,
          updatedAt: now,
        };
        writeLocalFile(data);
        return data.monthlyBudgets[idx];
      }
      const rec: MonthlyBudgetRecord = {
        id: newObjectIdHex(),
        userId: input.userId,
        familyId: input.familyId,
        month: input.month,
        budgetLimit: input.budgetLimit,
        currency: input.currency,
        createdAt: now,
        updatedAt: now,
      };
      data.monthlyBudgets.push(rec);
      writeLocalFile(data);
      return rec;
    },
  },

  agentMemories: {
    /**
     * Stores a household preference, product rejection, or note for the Food Intelligence Agent,
     * scoped to `userId` and `familyId`.
     *
     * @param input - Memory owner, family ID, `kind`, `content`, and optional `productRef`.
     * @returns Saved `AgentMemoryRecord`.
     */
    async create(input: {
      userId: string;
      familyId: string;
      kind: AgentMemoryKind;
      content: string;
      productRef?: string | null;
    }): Promise<AgentMemoryRecord> {
      const cleanedContent = input.content.trim().slice(0, 500);
      const cleanedRef = input.productRef ? input.productRef.trim().slice(0, 160) : null;
      if (storageMode === 'mongodb') {
        const d = await AgentMemoryModel.create({
          userId: input.userId,
          familyId: input.familyId,
          kind: input.kind,
          content: cleanedContent,
          productRef: cleanedRef,
        });
        return mapAgentMemoryDoc(d);
      }
      const data = readLocalFile();
      const rec: AgentMemoryRecord = {
        id: newObjectIdHex(),
        userId: input.userId,
        familyId: input.familyId,
        kind: input.kind,
        content: cleanedContent,
        productRef: cleanedRef,
        createdAt: new Date().toISOString(),
      };
      data.agentMemories.push(rec);
      writeLocalFile(data);
      return rec;
    },

    /**
     * Fetches household agent memories scoped strictly to `userId` and `familyId`,
     * newest first, optionally filtered by kind or keyword substring.
     *
     * @param userId - Authenticated owner's user ID.
     * @param familyId - Family group ID.
     * @param options - Optional `query`, `kind`, and `limit` filters.
     * @returns Array of matching `AgentMemoryRecord` entries.
     */
    async listByFamily(
      userId: string,
      familyId: string,
      options?: { query?: string; kind?: AgentMemoryKind; limit?: number }
    ): Promise<AgentMemoryRecord[]> {
      if (!isValidObjectId(userId) || !isValidObjectId(familyId)) return [];
      const limit = Math.max(1, Math.min(50, options?.limit ?? 20));
      const keyword = options?.query?.trim().toLowerCase() || '';

      let items: AgentMemoryRecord[];
      if (storageMode === 'mongodb') {
        const filter: Record<string, string> = { userId, familyId };
        if (options?.kind) filter.kind = options.kind;
        const docs = await AgentMemoryModel.find(filter)
          .sort({ createdAt: -1 })
          .limit(keyword ? 100 : limit)
          .lean();
        items = docs.map(mapAgentMemoryDoc);
      } else {
        const data = readLocalFile();
        items = data.agentMemories
          .filter(
            (m) =>
              m.userId === userId &&
              m.familyId === familyId &&
              (!options?.kind || m.kind === options.kind)
          )
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      }

      if (keyword) {
        items = items.filter(
          (m) =>
            m.content.toLowerCase().includes(keyword) ||
            (m.productRef && m.productRef.toLowerCase().includes(keyword))
        );
      }
      return items.slice(0, limit);
    },

    /**
     * Deletes a user-owned agent memory entry.
     *
     * @param id - Memory record ID.
     * @param userId - Authenticated owner's user ID.
     * @returns `true` if removed, otherwise `false`.
     */
    async deleteOwned(id: string, userId: string): Promise<boolean> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return false;
      if (storageMode === 'mongodb') {
        const res = await AgentMemoryModel.deleteOne({ _id: id, userId });
        return res.deletedCount > 0;
      }
      const data = readLocalFile();
      const before = data.agentMemories.length;
      data.agentMemories = data.agentMemories.filter((m) => !(m.id === id && m.userId === userId));
      if (data.agentMemories.length === before) return false;
      writeLocalFile(data);
      return true;
    },
  },

  pendingActions: {
    /**
     * Persists a proposed write action (`log_purchase` or `add_to_shopping_list`) with
     * `status: 'pending'` so nothing writes user data without explicit confirmation.
     */
    async create(input: {
      userId: string;
      familyId: string;
      type: PendingActionType;
      title: string;
      description: string;
      payload: Record<string, unknown>;
    }): Promise<PendingActionRecord> {
      if (storageMode === 'mongodb') {
        const d = await PendingActionModel.create({
          userId: input.userId,
          familyId: input.familyId,
          type: input.type,
          status: 'pending',
          title: input.title.trim().slice(0, 200),
          description: input.description.trim().slice(0, 500),
          payload: input.payload,
          resolvedAt: null,
        });
        return mapPendingActionDoc(d);
      }
      const data = readLocalFile();
      const rec: PendingActionRecord = {
        id: newObjectIdHex(),
        userId: input.userId,
        familyId: input.familyId,
        type: input.type,
        status: 'pending',
        title: input.title.trim().slice(0, 200),
        description: input.description.trim().slice(0, 500),
        payload: input.payload,
        createdAt: new Date().toISOString(),
        resolvedAt: null,
      };
      data.pendingActions.push(rec);
      writeLocalFile(data);
      return rec;
    },

    /**
     * Finds a pending action only if it belongs to `userId`.
     */
    async findOwnedById(id: string, userId: string): Promise<PendingActionRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      if (storageMode === 'mongodb') {
        const d = await PendingActionModel.findOne({ _id: id, userId }).lean();
        return d ? mapPendingActionDoc(d) : null;
      }
      const data = readLocalFile();
      return data.pendingActions.find((a) => a.id === id && a.userId === userId) ?? null;
    },

    /**
     * Marks a pending action as `'confirmed'` or `'rejected'` with timestamp, scoped by `userId`.
     */
    async resolveOwned(
      id: string,
      userId: string,
      status: 'confirmed' | 'rejected'
    ): Promise<PendingActionRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      const resolvedAt = new Date();
      if (storageMode === 'mongodb') {
        const d = await PendingActionModel.findOneAndUpdate(
          { _id: id, userId, status: 'pending' },
          { $set: { status, resolvedAt } },
          { new: true }
        ).lean();
        return d ? mapPendingActionDoc(d) : null;
      }
      const data = readLocalFile();
      const idx = data.pendingActions.findIndex(
        (a) => a.id === id && a.userId === userId && a.status === 'pending'
      );
      if (idx === -1) return null;
      data.pendingActions[idx] = {
        ...data.pendingActions[idx],
        status,
        resolvedAt: resolvedAt.toISOString(),
      };
      writeLocalFile(data);
      return data.pendingActions[idx];
    },
  },

  shoppingList: {
    /**
     * Lists shopping-list items owned by a user, optionally filtered by family group.
     */
    async listByUser(userId: string, familyId?: string): Promise<ShoppingListItemRecord[]> {
      if (!isValidObjectId(userId)) return [];
      if (storageMode === 'mongodb') {
        const filter: Record<string, string> = { userId };
        if (familyId && isValidObjectId(familyId)) filter.familyId = familyId;
        const docs = await ShoppingListItemModel.find(filter).sort({ createdAt: -1 }).lean();
        return docs.map(mapShoppingListItemDoc);
      }
      const data = readLocalFile();
      return data.shoppingList
        .filter((s) => s.userId === userId && (!familyId || s.familyId === familyId))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },

    /**
     * Adds an item to the household shopping list (called only after user confirmation).
     */
    async create(input: Omit<ShoppingListItemRecord, 'id' | 'createdAt'>): Promise<ShoppingListItemRecord> {
      if (storageMode === 'mongodb') {
        const d = await ShoppingListItemModel.create(input);
        return mapShoppingListItemDoc(d);
      }
      const data = readLocalFile();
      const rec: ShoppingListItemRecord = {
        ...input,
        id: newObjectIdHex(),
        createdAt: new Date().toISOString(),
      };
      data.shoppingList.push(rec);
      writeLocalFile(data);
      return rec;
    },

    /**
     * Deletes a user-owned shopping list item.
     */
    async deleteOwned(id: string, userId: string): Promise<boolean> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return false;
      if (storageMode === 'mongodb') {
        const res = await ShoppingListItemModel.deleteOne({ _id: id, userId });
        return res.deletedCount > 0;
      }
      const data = readLocalFile();
      const before = data.shoppingList.length;
      data.shoppingList = data.shoppingList.filter((s) => !(s.id === id && s.userId === userId));
      if (data.shoppingList.length === before) return false;
      writeLocalFile(data);
      return true;
    },
  },
};
