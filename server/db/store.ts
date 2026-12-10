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
  FamilyMemberModel,
  FamilyModel,
  MonthlyBudgetModel,
  PurchaseHistoryModel,
  UserModel,
} from '../models/schemas.ts';
import type {
  FamilyMemberRecord,
  FamilyRecord,
  MonthlyBudgetRecord,
  PurchaseRecord,
  UserRecord,
} from '../types.ts';

interface LocalDatabaseFile {
  users: UserRecord[];
  families: FamilyRecord[];
  familyMembers: FamilyMemberRecord[];
  purchases: PurchaseRecord[];
  monthlyBudgets: MonthlyBudgetRecord[];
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
      return { users: [], families: [], familyMembers: [], purchases: [], monthlyBudgets: [] };
    }
    const raw = fs.readFileSync(DATA_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LocalDatabaseFile>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      families: Array.isArray(parsed.families) ? parsed.families : [],
      familyMembers: Array.isArray(parsed.familyMembers) ? parsed.familyMembers : [],
      purchases: Array.isArray(parsed.purchases) ? parsed.purchases : [],
      monthlyBudgets: Array.isArray(parsed.monthlyBudgets) ? parsed.monthlyBudgets : [],
    };
  } catch {
    return { users: [], families: [], familyMembers: [], purchases: [], monthlyBudgets: [] };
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
        return docs.map((d) => ({
          id: String(d._id),
          userId: String(d.userId),
          name: d.name,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        }));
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
        if (!d) return null;
        return {
          id: String(d._id),
          userId: String(d.userId),
          name: d.name,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        };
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
        return {
          id: String(d._id),
          userId: String(d.userId),
          name: d.name,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        };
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
        if (!d) return null;
        return {
          id: String(d._id),
          userId: String(d.userId),
          name: d.name,
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        };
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
          // Cascade: do not orphan purchase history or budgets (DATA-01).
          await PurchaseHistoryModel.deleteMany({ familyId: id, userId });
          await MonthlyBudgetModel.deleteMany({ familyId: id, userId });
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
        return docs.map((d) => ({
          id: String(d._id),
          familyId: String(d.familyId),
          userId: String(d.userId),
          name: d.name,
          age: d.age ?? null,
          allergies: d.allergies ?? [],
          dietaryRestrictions: d.dietaryRestrictions ?? [],
          foodsToAvoid: d.foodsToAvoid ?? [],
          nutritionalPreferences: d.nutritionalPreferences ?? [],
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        }));
      }
      const data = readLocalFile();
      return data.familyMembers.filter(
        (m) => m.userId === userId && (!familyId || m.familyId === familyId)
      );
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
        if (!d) return null;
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
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        };
      }
      const data = readLocalFile();
      return data.familyMembers.find((m) => m.id === id && m.userId === userId) ?? null;
    },

    /**
     * Creates a new family member health/dietary profile.
     *
     * @param input - Member fields (`familyId`, `userId`, `name`, `age`, allergies, restrictions, preferences).
     * @returns Newly persisted `FamilyMemberRecord`.
     */
    async create(input: Omit<FamilyMemberRecord, 'id' | 'createdAt' | 'updatedAt'>): Promise<FamilyMemberRecord> {
      if (storageMode === 'mongodb') {
        const d = await FamilyMemberModel.create(input);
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
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        };
      }
      const data = readLocalFile();
      const now = new Date().toISOString();
      const rec: FamilyMemberRecord = {
        ...input,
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
      updates: Partial<Pick<FamilyMemberRecord, 'name' | 'age' | 'allergies' | 'dietaryRestrictions' | 'foodsToAvoid' | 'nutritionalPreferences' | 'familyId'>>
    ): Promise<FamilyMemberRecord | null> {
      if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
      if (storageMode === 'mongodb') {
        const d = await FamilyMemberModel.findOneAndUpdate(
          { _id: id, userId },
          { $set: updates },
          { new: true }
        ).lean();
        if (!d) return null;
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
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        };
      }
      const data = readLocalFile();
      const idx = data.familyMembers.findIndex((m) => m.id === id && m.userId === userId);
      if (idx === -1) return null;
      data.familyMembers[idx] = {
        ...data.familyMembers[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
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
        return docs.map((d) => ({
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
        }));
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
        return docs.map((d) => ({
          id: String(d._id),
          userId: String(d.userId),
          familyId: String(d.familyId),
          month: d.month,
          budgetLimit: d.budgetLimit,
          currency: d.currency || 'USD',
          createdAt: d.createdAt.toISOString(),
          updatedAt: d.updatedAt.toISOString(),
        }));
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
        return {
          id: String(d!._id),
          userId: String(d!.userId),
          familyId: String(d!.familyId),
          month: d!.month,
          budgetLimit: d!.budgetLimit,
          currency: d!.currency || 'USD',
          createdAt: d!.createdAt.toISOString(),
          updatedAt: d!.updatedAt.toISOString(),
        };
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
};
